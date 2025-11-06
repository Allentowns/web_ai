import { NextResponse } from 'next/server';
import axios from 'axios';
import * as cheerio from 'cheerio';

// 严格限制爬取的目标 URL
const ALLOWED_PROTOCOLS = ['http:', 'https:'];

// User-Agent池（模拟真实浏览器）
const USER_AGENTS = [
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
];

// 获取随机User-Agent
function getRandomUserAgent(): string {
    return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

// 生成随机延迟（毫秒）
function getRandomDelay(min: number = 500, max: number = 2000): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

// 延迟函数
function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// 辅助函数：解析关键字字符串（支持逗号或空格分隔）
function parseKeywords(keywordString: string): string[] {
    if (!keywordString || keywordString.trim() === '') {
        return [];
    }
    
    // 支持逗号或空格分隔，或两者混合
    return keywordString
        .split(/[,\s]+/)
        .map(k => k.trim())
        .filter(k => k.length > 0);
}

// 辅助函数：判断URL是否是PDF文件
function isPdfFile(url: string): boolean {
    try {
        const urlObj = new URL(url);
        const pathname = urlObj.pathname.toLowerCase();
        return pathname.endsWith('.pdf');
    } catch {
        return false;
    }
}

// 辅助函数：判断URL是否是媒体资源（图片、视频、音频等）
function isMediaResource(url: string): boolean {
    try {
        const urlObj = new URL(url);
        const pathname = urlObj.pathname.toLowerCase();
        
        // PDF 文件不算媒体资源（会被特殊处理）
        if (pathname.endsWith('.pdf')) {
            return false;
        }
        
        // 常见的媒体资源扩展名
        const mediaExtensions = [
            // 图片
            '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp', '.tiff', '.tif',
            // 视频
            '.mp4', '.avi', '.mov', '.wmv', '.flv', '.webm', '.mkv', '.m4v',
            // 音频
            '.mp3', '.wav', '.ogg', '.aac', '.flac', '.m4a', '.wma',
            // 其他资源
           '.zip', '.rar', '.7z', '.tar', '.gz',
            '.exe', '.dmg', '.deb', '.rpm',
            '.css', '.js', '.json', '.xml', '.woff', '.woff2', '.ttf', '.eot',
        ];
        
        // 检查路径是否以媒体扩展名结尾
        for (const ext of mediaExtensions) {
            if (pathname.endsWith(ext)) {
                return true;
            }
        }
        
        // 检查URL参数中是否包含图片处理参数（如OSS的图片处理参数）
        const queryParams = urlObj.searchParams.toString().toLowerCase();
        if (queryParams.includes('x-oss-process=image') || 
            queryParams.includes('image/resize') ||
            queryParams.includes('image/format') ||
            (pathname.includes('/asset/') && (queryParams.includes('f=webp') || queryParams.includes('f=jpg')))) {
            return true;
        }
        
        return false;
    } catch {
        return false;
    }
}

// 辅助函数：检查URL是否匹配任意关键字
function matchesAnyKeyword(url: string, keywords: string[]): boolean {
    if (keywords.length === 0) return true; // 如果没有关键字，返回true（不过滤）
    
    const urlLower = url.toLowerCase();
    return keywords.some(keyword => urlLower.includes(keyword.toLowerCase()));
}

// 辅助函数：从HTML中提取所有URL链接
function extractUrls(html: string, baseUrl: string, keyword: string): string[] {
    const $ = cheerio.load(html);
    const urls = new Set<string>();
    
    // 解析多个关键字
    const keywords = parseKeywords(keyword);
    
    // 获取基础URL对象（用于生成hash链接）
    let baseUrlObj: URL;
    try {
        baseUrlObj = new URL(baseUrl);
    } catch {
        return [];
    }
    
    const basePath = `${baseUrlObj.protocol}//${baseUrlObj.host}${baseUrlObj.pathname}`;

    // 辅助函数：提取并处理URL
    const processUrl = (urlString: string, source: string) => {
        if (!urlString || urlString.trim() === '') return;

        try {
            // 处理相对hash链接（如 #specifications）
            let absoluteUrl: string;
            if (urlString.startsWith('#')) {
                // 如果是纯hash链接，直接拼接到baseUrl
                absoluteUrl = baseUrl + urlString;
            } else {
                // 将相对URL转换为绝对URL
                absoluteUrl = new URL(urlString, baseUrl).href;
            }
            
            // 过滤掉媒体资源（图片、视频、音频等），但保留PDF文件
            if (isMediaResource(absoluteUrl)) {
                console.log(`[EXTRACT] Skipped media resource from ${source}: ${absoluteUrl}`);
                return;
            }
            
            const urlObj = new URL(absoluteUrl);
            
            // 检查是否是PDF文件（PDF文件会被添加到集合，但不会在下一层爬取）
            const isPdf = isPdfFile(absoluteUrl);

            // 检查协议
            if (!ALLOWED_PROTOCOLS.includes(urlObj.protocol)) {
                return;
            }

            // 保留路径和hash（用于关键字匹配和显示）
            // 注意：hash部分不会发送到服务器，但保留它可以帮助识别页面内的锚点
            const urlWithHash = `${urlObj.protocol}//${urlObj.host}${urlObj.pathname}${urlObj.hash}`;

            // 调试：输出提取的URL
            if (urlObj.hash) {
                console.log(`[EXTRACT] Found hash link from ${source}: ${urlWithHash}, keywords:`, keywords);
            }

            // 检查URL中是否包含任意关键字（不区分大小写）
            // 使用包含hash的URL进行匹配，以便能匹配到如 #specifications 这样的锚点
            if (matchesAnyKeyword(urlWithHash, keywords)) {
                if (isPdf) {
                    console.log(`[EXTRACT] ✅ Matched PDF file from ${source}: ${urlWithHash} (will be added to results but not crawled in next layer)`);
                } else {
                    console.log(`[EXTRACT] ✅ Matched URL from ${source}: ${urlWithHash}`);
                }
                // 存储包含hash的完整URL（用于显示），但实际爬取时会使用不带hash的URL
                urls.add(urlWithHash);
            } else {
                // 调试：输出所有提取到的URL（即使不匹配关键字），帮助排查问题
                if (urlObj.pathname.includes('pdplist') || urlObj.pathname.includes('product') || urlObj.pathname.includes('61456') || urlObj.pathname.includes('91992')) {
                    console.log(`[EXTRACT] ⚠️ Found potential product URL (not matched by keywords: ${keywords.join(', ')}) from ${source}: ${urlWithHash}`);
                    console.log(`[EXTRACT]    URL pathname: ${urlObj.pathname}, searching for keywords: ${keywords.join(', ')}`);
                    console.log(`[EXTRACT]    URL lower: ${urlWithHash.toLowerCase()}, keywords lower: ${keywords.map(k => k.toLowerCase()).join(', ')}`);
                }
            }
        } catch (error) {
            // 调试：输出错误信息
            console.log(`[EXTRACT] Failed to process URL from ${source} "${urlString}":`, error);
            return;
        }
    };

    // 提取所有 a 标签的 href（优先提取，因为这是最可靠的链接）
    const allLinks = $('a[href]');
    console.log(`[EXTRACT] Total <a href> links found: ${allLinks.length}`);
    
    allLinks.each((_, element) => {
        const href = $(element).attr('href');
        if (href) {
            // 调试：输出所有提取到的href（特别是包含product/pdplist的）
            if (href.includes('pdplist') || href.includes('91992') || href.includes('61456')) {
                console.log(`[EXTRACT] Found href link: ${href} (will be converted to absolute URL)`);
                console.log(`[EXTRACT] Base URL: ${baseUrl}`);
                console.log(`[EXTRACT] Element classes: ${$(element).attr('class') || 'none'}`);
            }
            processUrl(href, 'href');
        }
    });
    
    // 额外检查：如果HTML中有包含 pdplist 的文本，尝试提取
    const htmlText = $.html();
    console.log(`[EXTRACT] HTML text length: ${htmlText.length}`);
    
    // 首先检查 HTML 中是否包含 pdplist 关键字
    const hasPdplist = htmlText.includes('pdplist');
    const has91992 = htmlText.includes('91992');
    console.log(`[EXTRACT] HTML contains 'pdplist': ${hasPdplist}, contains '91992': ${has91992}`);
    
    // 如果包含 pdplist，尝试提取所有可能的 URL
    if (hasPdplist || has91992) {
        // 提取所有包含 pdplist 的 href 属性（包括动态生成的）
        const hrefMatches = htmlText.match(/href\s*=\s*["']([^"']*pdplist[^"']*)["']/gi);
        if (hrefMatches) {
            console.log(`[EXTRACT] Found href attributes with pdplist: ${hrefMatches.length}`);
            hrefMatches.forEach(match => {
                const urlMatch = match.match(/href\s*=\s*["']([^"']+)["']/i);
                if (urlMatch && urlMatch[1]) {
                    const url = urlMatch[1].trim();
                    console.log(`[EXTRACT] Extracted URL from href: ${url}`);
                    processUrl(url, 'href-attribute');
                }
            });
        }
        
        // 提取所有包含 pdplist 的 data-* 属性
        const dataMatches = htmlText.match(/data-[^=]*\s*=\s*["']([^"']*pdplist[^"']*)["']/gi);
        if (dataMatches) {
            console.log(`[EXTRACT] Found data attributes with pdplist: ${dataMatches.length}`);
            dataMatches.forEach(match => {
                const urlMatch = match.match(/=\s*["']([^"']+)["']/i);
                if (urlMatch && urlMatch[1]) {
                    const url = urlMatch[1].trim();
                    console.log(`[EXTRACT] Extracted URL from data attribute: ${url}`);
                    processUrl(url, 'data-attribute');
                }
            });
        }
        
        // 从 script 标签中提取 URL（可能包含在 JavaScript 中）
        $('script').each((_, element) => {
            const scriptContent = $(element).html() || '';
            if (scriptContent.includes('pdplist')) {
                // 提取 script 中的 URL
                const scriptMatches = scriptContent.match(/["']([^"']*\/pdplist\/\d+[^"']*)["']/g);
                if (scriptMatches) {
                    console.log(`[EXTRACT] Found pdplist URLs in script: ${scriptMatches.length}`);
                    scriptMatches.forEach(match => {
                        const url = match.replace(/["']/g, '').trim();
                        console.log(`[EXTRACT] Extracted URL from script: ${url}`);
                        processUrl(url, 'script-content');
                    });
                }
            }
        });
        
        // 搜索所有可能的 pdplist URL 模式
        const pdplistPatterns = [
            /\/cn\/products\/pdplist\/\d+/g,  // 标准模式
            /\/products\/pdplist\/\d+/g,      // 不带 /cn 前缀
            /pdplist\/\d+/g,                  // 只有 pdplist 部分
        ];
        
        const allPdplistMatches: string[] = [];
        pdplistPatterns.forEach((pattern, index) => {
            const matches = htmlText.match(pattern);
            if (matches) {
                console.log(`[EXTRACT] Pattern ${index} matched: ${matches.length} results`);
                matches.forEach(match => {
                    // 清理引号和空格
                    const cleanMatch = match.trim();
                    // 确保是相对路径或以 / 开头
                    if (cleanMatch.startsWith('/')) {
                        allPdplistMatches.push(cleanMatch);
                    } else if (cleanMatch.includes('pdplist/')) {
                        // 提取 pdplist/ 之后的部分
                        const pdplistMatch = cleanMatch.match(/(\/cn\/products\/pdplist\/\d+|\/products\/pdplist\/\d+|pdplist\/\d+)/);
                        if (pdplistMatch) {
                            let url = pdplistMatch[0];
                            if (!url.startsWith('/')) {
                                url = '/cn/products/' + url;
                            }
                            allPdplistMatches.push(url);
                        }
                    }
                });
            }
        });
        
        if (allPdplistMatches.length > 0) {
            const uniqueMatches = [...new Set(allPdplistMatches)];
            console.log(`[EXTRACT] Found pdplist URLs in HTML text: ${uniqueMatches.join(', ')}`);
            uniqueMatches.forEach(match => {
                // 确保URL是完整的路径
                let fullUrl = match;
                if (!match.startsWith('http')) {
                    if (!match.startsWith('/')) {
                        fullUrl = '/cn/products/' + match;
                    }
                    fullUrl = new URL(fullUrl, baseUrl).href;
                }
                // 检查是否已经存在（考虑带/不带尾部斜杠的情况）
                const urlWithoutSlash = fullUrl.replace(/\/$/, '');
                const urlWithSlash = urlWithoutSlash + '/';
                if (!urls.has(fullUrl) && !urls.has(urlWithoutSlash) && !urls.has(urlWithSlash)) {
                    console.log(`[EXTRACT] Manually processing pdplist URL from HTML text: ${match} -> ${fullUrl}`);
                    processUrl(fullUrl.startsWith('http') ? fullUrl : match, 'html-text');
                }
            });
        }
        
        // 尝试更宽松的搜索
        const looseMatch = htmlText.match(/([^"'\s<>]*\/pdplist\/\d+[^"'\s<>]*)/g);
        if (looseMatch) {
            console.log(`[EXTRACT] Loose match found: ${looseMatch.length} results`);
            const uniqueLoose = [...new Set(looseMatch)];
            uniqueLoose.forEach(match => {
                const cleanMatch = match.replace(/["']/g, '').trim();
                if (cleanMatch.startsWith('/') || cleanMatch.includes('pdplist/')) {
                    console.log(`[EXTRACT] Processing loose match: ${cleanMatch}`);
                    processUrl(cleanMatch, 'html-text-loose');
                }
            });
        }
    } else {
        console.log(`[EXTRACT] HTML does not contain 'pdplist' keyword - may be loaded via JavaScript`);
    }

    // 提取所有元素的 data-url 属性（通常用于JS跳转的链接）
    $('[data-url]').each((_, element) => {
        // 如果该元素的父级已经有 <a> 标签，跳过（避免重复）
        if ($(element).closest('a[href]').length > 0) {
            return;
        }
        const dataUrl = $(element).attr('data-url');
        if (dataUrl) {
            processUrl(dataUrl, 'data-url');
        }
    });

    // 提取所有元素的 data-href 属性（另一种常见的链接属性）
    $('[data-href]').each((_, element) => {
        if ($(element).closest('a[href]').length > 0) {
            return;
        }
        const dataHref = $(element).attr('data-href');
        if (dataHref) {
            processUrl(dataHref, 'data-href');
        }
    });

    // 提取所有元素的 data-link 属性
    $('[data-link]').each((_, element) => {
        if ($(element).closest('a[href]').length > 0) {
            return;
        }
        const dataLink = $(element).attr('data-link');
        if (dataLink) {
            processUrl(dataLink, 'data-link');
        }
    });

    // 提取所有元素的 onclick 属性中的URL（常见于JS跳转）
    $('[onclick]').each((_, element) => {
        // 如果该元素的父级已经有 <a> 标签，跳过（避免重复）
        if ($(element).closest('a[href]').length > 0) {
            return;
        }
        const onclick = $(element).attr('onclick');
        if (onclick) {
            // 尝试提取 onclick 中的 URL（如 window.location.href='...' 或 window.open('...')）
            const urlMatch = onclick.match(/(?:window\.location\.href|window\.open|location\.href)\s*=\s*['"]([^'"]+)['"]/);
            if (urlMatch && urlMatch[1]) {
                processUrl(urlMatch[1], 'onclick');
            }
        }
    });

    // 提取 script 标签中的 URL（从JSON数据、变量等中提取）
    $('script').each((_, element) => {
        const scriptContent = $(element).html() || '';
        if (!scriptContent) return;

        // 尝试从JSON数据中提取URL（如 {"url": "...", "link": "...", "href": "..."}）
        const jsonUrlMatches = scriptContent.match(/(?:url|link|href|path|src)\s*[:=]\s*['"](https?:\/\/[^'"]+)['"]/gi);
        if (jsonUrlMatches) {
            jsonUrlMatches.forEach(match => {
                const urlMatch = match.match(/['"](https?:\/\/[^'"]+)['"]/);
                if (urlMatch && urlMatch[1]) {
                    processUrl(urlMatch[1], 'script-json');
                }
            });
        }

        // 尝试从变量赋值中提取URL（如 var url = "..."; 或 const link = "..."）
        const varUrlMatches = scriptContent.match(/(?:url|link|href|path|src)\s*=\s*['"](https?:\/\/[^'"]+)['"]/gi);
        if (varUrlMatches) {
            varUrlMatches.forEach(match => {
                const urlMatch = match.match(/['"](https?:\/\/[^'"]+)['"]/);
                if (urlMatch && urlMatch[1]) {
                    processUrl(urlMatch[1], 'script-var');
                }
            });
        }
    });

    // 提取所有包含 URL 模式的 data-* 属性（如 data-id 可能包含产品ID，可以拼接URL）
    // 但这里我们只提取明确的URL格式的data属性
    // 注意：不能使用 [data-*] 选择器（无效CSS），需要遍历所有元素
    $('*').each((_, element) => {
        if ($(element).closest('a[href]').length > 0) {
            return;
        }
        // 获取所有data属性（通过 cheerio 的 attr 方法）
        const $el = $(element);
        // 常见的数据属性名
        const dataAttrNames = ['data-url', 'data-href', 'data-link', 'data-path', 'data-target'];
        dataAttrNames.forEach(attrName => {
            const value = $el.attr(attrName);
            // 如果值看起来像URL（以http://或https://开头）
            if (value && typeof value === 'string' && /^https?:\/\//i.test(value)) {
                processUrl(value, attrName);
            }
        });
    });

    // 注意：不再提取 img、data-original、data-src 等媒体资源属性
    // 因为这些通常是图片URL，不是可爬取的页面链接
    // 如果图片外包裹了 <a> 标签，上面的代码已经提取了 <a href>

    // 额外检查：查找页面上的所有ID和name属性，生成hash链接（如 #specifications）
    // 这样可以捕获页面内锚点链接，即使它们没有在<a href>中明确声明
    // 查找所有有ID的元素
    $('[id]').each((_, element) => {
        const id = $(element).attr('id');
        if (id) {
            const hashUrl = `${basePath}#${id}`;
            // 检查hash部分是否匹配关键字（例如：specifications）
            if (matchesAnyKeyword(hashUrl, keywords)) {
                urls.add(hashUrl);
            }
        }
    });
    
    // 查找所有有name属性的元素（如 <a name="specifications">）
    $('[name]').each((_, element) => {
        const name = $(element).attr('name');
        if (name) {
            const hashUrl = `${basePath}#${name}`;
            // 检查hash部分是否匹配关键字
            if (matchesAnyKeyword(hashUrl, keywords)) {
                urls.add(hashUrl);
            }
        }
    });

    return Array.from(urls);
}

// 辅助函数：生成随机请求头
function getRandomHeaders(url: string): Record<string, string> {
    const urlObj = new URL(url);
    return {
        'User-Agent': getRandomUserAgent(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
        'Accept-Language': 'zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7',
        'Accept-Encoding': 'gzip, deflate, br',
        'Accept-Charset': 'UTF-8',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
        'Sec-Fetch-User': '?1',
        'Cache-Control': 'max-age=0',
        'Referer': urlObj.origin,
        'DNT': '1',
    };
}

// 辅助函数：爬取单个URL并返回HTML
async function fetchUrl(url: string, signal?: AbortSignal, enableAntiCrawl: boolean = false): Promise<string> {
    try {
        // 如果启用反爬虫措施，添加随机延迟
        if (enableAntiCrawl) {
            const delay = getRandomDelay(300, 1500);
            await sleep(delay);
        }

        // 根据是否启用反爬虫措施选择请求头
        const headers = enableAntiCrawl 
            ? getRandomHeaders(url)
            : {
                'User-Agent': 'Mozilla/5.0 (compatible; NextjsCrawler/1.0)',
            };

        const response = await axios.get(url, {
            headers,
            timeout: 15000,
            maxRedirects: 5,
            signal: signal, // 支持取消信号
            validateStatus: (status) => status < 500, // 接受400-499状态码
        });
        return response.data;
    } catch (error) {
        // 如果是取消错误，直接抛出
        if (axios.isCancel(error) || (error as Error).name === 'AbortError') {
            throw error;
        }
        console.error(`[CRAWLER] Failed to fetch ${url}:`, error);
        throw error;
    }
}

// 辅助函数：爬取多个URL（并发控制）
async function fetchUrls(urls: string[], maxConcurrent: number = 5, signal?: AbortSignal, enableAntiCrawl: boolean = false): Promise<Map<string, string>> {
    const results = new Map<string, string>();
    const errors = new Map<string, Error>();

    // 检查是否已取消
    const checkAborted = () => {
        if (signal?.aborted) {
            throw new Error('请求已被取消');
        }
    };

    // 分批处理，控制并发数
    for (let i = 0; i < urls.length; i += maxConcurrent) {
        checkAborted();
        
        const batch = urls.slice(i, i + maxConcurrent);
        const promises = batch.map(async (url, index) => {
            try {
                checkAborted();
                // 如果启用反爬虫措施，在批次内添加随机延迟
                if (enableAntiCrawl && index > 0) {
                    const batchDelay = getRandomDelay(100, 500);
                    await sleep(batchDelay);
                }
                const html = await fetchUrl(url, signal, enableAntiCrawl);
                results.set(url, html);
            } catch (error) {
                if (signal?.aborted) {
                    throw error;
                }
                errors.set(url, error instanceof Error ? error : new Error('Unknown error'));
            }
        });
        await Promise.all(promises);
        
        // 如果启用反爬虫措施，批次之间添加延迟
        if (enableAntiCrawl && i + maxConcurrent < urls.length) {
            const batchDelay = getRandomDelay(500, 1500);
            await sleep(batchDelay);
        }
    }

    return results;
}

export async function POST(request: Request) {
    // 检查请求是否已被取消
    const checkAborted = () => {
        if (request.signal?.aborted) {
            throw new Error('请求已被取消');
        }
    };

    try {
        checkAborted();
        const body = await request.json();
        const { startUrl, depth, keyword, enableAntiCrawl = false } = body;

        // --- 1. 输入验证 ---
        if (!startUrl || typeof startUrl !== 'string') {
            return NextResponse.json(
                { message: '起始 URL 不能为空且必须是字符串格式。' },
                { status: 400 }
            );
        }

        if (!depth || typeof depth !== 'number' || depth < 1 || depth > 10) {
            return NextResponse.json(
                { message: '爬取层数必须是 1-10 之间的数字。' },
                { status: 400 }
            );
        }

        if (!keyword || typeof keyword !== 'string' || keyword.trim() === '') {
            return NextResponse.json(
                { message: '关键字不能为空。' },
                { status: 400 }
            );
        }

        // 验证起始URL
        let parsedUrl: URL;
        try {
            parsedUrl = new URL(startUrl);
        } catch {
            return NextResponse.json(
                { message: '起始 URL 格式无效。' },
                { status: 400 }
            );
        }

        if (!ALLOWED_PROTOCOLS.includes(parsedUrl.protocol)) {
            return NextResponse.json(
                { message: '仅支持 HTTP 或 HTTPS 协议。' },
                { status: 400 }
            );
        }

        console.log(`[CRAWLER] Starting multi-layer crawl: startUrl=${startUrl}, depth=${depth}, keyword=${keyword}`);

        // --- 2. 多层级爬取 ---
        const allUrls = new Set<string>(); // 存储所有已发现的URL（用于去重，不带hash）
        const allUrlsWithHash = new Map<string, Set<string>>(); // 存储带hash的完整URL（key: 不带hash的URL, value: Set of 带hash的URL）
        const allFoundUrls = new Set<string>(); // 存储所有找到的URL（包括带hash的完整URL，用于最终返回）
        const layers: { layer: number; urls: string[]; count: number }[] = [];
        let currentLayerUrls: string[] = [startUrl];
        const processedUrls = new Set<string>(); // 跟踪已经爬取过的URL
        
        // 初始化：将起始URL添加到allUrls（不带hash的版本）
        const startUrlObj = new URL(startUrl);
        const startUrlWithoutHash = `${startUrlObj.protocol}//${startUrlObj.host}${startUrlObj.pathname}`;
        allUrls.add(startUrlWithoutHash);

        for (let currentDepth = 1; currentDepth <= depth; currentDepth++) {
            console.log(`[CRAWLER] Processing layer ${currentDepth}, URLs to process: ${currentLayerUrls.length}`);

            if (currentLayerUrls.length === 0) {
                console.log(`[CRAWLER] No URLs to process at layer ${currentDepth}, stopping.`);
                break;
            }

            // 爬取当前层的所有URL
            const htmlMap = await fetchUrls(currentLayerUrls, 5, request.signal, enableAntiCrawl);
            const currentLayerFoundUrls = new Set<string>(); // 当前层新发现的URL

            // 处理每个URL的HTML，提取链接
            for (const [url, html] of htmlMap.entries()) {
                processedUrls.add(url);
                try {
                    const extractedUrls = extractUrls(html, url, keyword);

                    // 将提取的URL添加到当前层的结果中（只要包含关键字）
                    for (const extractedUrl of extractedUrls) {
                        // 提取不带hash的URL用于去重（因为hash不会影响服务器返回的内容）
                        let urlForDeduplication = extractedUrl;
                        try {
                            const urlObj = new URL(extractedUrl);
                            urlForDeduplication = `${urlObj.protocol}//${urlObj.host}${urlObj.pathname}`;
                        } catch {
                            // 如果解析失败，使用原URL
                        }
                        
                        // 检查是否已经存在于之前所有层中（基于不带hash的URL）
                        // 对于带hash的URL，即使基础URL已被处理，也应该添加到结果中
                        const isHashUrl = extractedUrl.includes('#');
                        
                        // 总是将找到的URL添加到allFoundUrls（用于最终返回）
                        allFoundUrls.add(extractedUrl);
                        
                        if (!allUrls.has(urlForDeduplication)) {
                            // 这是一个新的URL（之前没有见过）
                            currentLayerFoundUrls.add(extractedUrl);
                            // 存储不带hash的URL用于去重
                            allUrls.add(urlForDeduplication);
                            // 存储带hash的完整URL（使用Set来存储多个hash版本）
                            if (!allUrlsWithHash.has(urlForDeduplication)) {
                                allUrlsWithHash.set(urlForDeduplication, new Set<string>());
                            }
                            allUrlsWithHash.get(urlForDeduplication)!.add(extractedUrl);
                        } else if (isHashUrl) {
                            // 如果URL已存在但新的URL包含hash，添加到hash集合中
                            if (!allUrlsWithHash.has(urlForDeduplication)) {
                                allUrlsWithHash.set(urlForDeduplication, new Set<string>());
                            }
                            allUrlsWithHash.get(urlForDeduplication)!.add(extractedUrl);
                            // 对于hash URL，即使基础URL已被处理，也添加到当前层结果中
                            currentLayerFoundUrls.add(extractedUrl);
                            console.log(`[CRAWLER] Adding hash URL to current layer: ${extractedUrl}`);
                        } else {
                            // 如果是不带hash的URL且已存在，也要添加到当前层结果中（用于显示）
                            currentLayerFoundUrls.add(extractedUrl);
                        }
                    }
                } catch (error) {
                    console.error(`[CRAWLER] Error processing ${url}:`, error);
                    // 继续处理下一个URL，不中断整个流程
                }
            }

            // 记录当前层的结果（包括带hash的URL）
            const layerUrls = Array.from(currentLayerFoundUrls);
            console.log(`[CRAWLER] Layer ${currentDepth} found ${layerUrls.length} URLs:`, layerUrls);
            if (layerUrls.length > 0) {
                layers.push({
                    layer: currentDepth,
                    urls: layerUrls,
                    count: layerUrls.length,
                });
            }

            // 准备下一层的URL列表（当前层发现的URL，用于下一层爬取）
            // 移除hash部分，因为hash不会影响服务器返回的内容
            // 同时过滤掉PDF文件，因为PDF文件只加入结果集，不进行下一层爬取
            if (currentDepth < depth) {
                currentLayerUrls = Array.from(currentLayerFoundUrls)
                    .map(url => {
                        try {
                            const urlObj = new URL(url);
                            return `${urlObj.protocol}//${urlObj.host}${urlObj.pathname}`;
                        } catch {
                            return url;
                        }
                    })
                    .filter(url => {
                        // 过滤掉PDF文件（基于不带hash的URL进行检查）
                        if (isPdfFile(url)) {
                            console.log(`[CRAWLER] Skipping PDF file for next layer crawl: ${url}`);
                            return false;
                        }
                        return true;
                    });
            }
        }

        // --- 3. 返回结果 ---
        // 返回所有找到的URL（包括带hash的完整URL）
        // 使用allFoundUrls来确保所有层发现的URL都被包含
        let finalUrls = Array.from(allFoundUrls);
        
        // 如果allFoundUrls为空（不应该发生），使用fallback逻辑
        if (finalUrls.length === 0) {
            const finalUrlsSet = new Set<string>();
            
            // 首先添加所有带hash的URL（这些是用户真正想要的结果）
            allUrlsWithHash.forEach((hashUrls) => {
                hashUrls.forEach((urlWithHash) => {
                    finalUrlsSet.add(urlWithHash);
                });
            });
            
            // 然后添加不带hash的URL（如果还没有对应的hash版本）
            // 但排除起始URL本身（除非它没有hash版本）
            allUrls.forEach((urlWithoutHash) => {
                if (!allUrlsWithHash.has(urlWithoutHash) && urlWithoutHash !== startUrlWithoutHash) {
                    finalUrlsSet.add(urlWithoutHash);
                }
            });
            
            finalUrls = Array.from(finalUrlsSet);
        }

        console.log(`[CRAWLER] Crawl completed. Total URLs found: ${finalUrls.length}`);
        console.log(`[CRAWLER] allUrls size: ${allUrls.size}, allUrlsWithHash size: ${allUrlsWithHash.size}`);
        console.log(`[CRAWLER] Final URLs:`, finalUrls);

        return NextResponse.json({
            success: true,
            urls: finalUrls,
            totalUrls: finalUrls.length,
            layers: layers,
        });

    } catch (error: unknown) {
        // 检查是否是取消请求
        const isCancelError = error instanceof Error && (
            error.message === '请求已被取消' || 
            error.name === 'AbortError' || 
            (error as { code?: string }).code === 'ERR_CANCELED'
        );
        if (isCancelError) {
            console.log('[CRAWLER] Request cancelled by user');
            return NextResponse.json(
                { 
                    success: false,
                    message: '爬取已取消',
                    urls: [],
                    totalUrls: 0,
                    layers: []
                },
                { status: 499 } // 499 Client Closed Request
            );
        }

        // 详细的错误日志
        console.error('[CRAWLER ERROR]', error);
        if (error instanceof Error) {
            console.error('[CRAWLER ERROR] Error name:', error.name);
            console.error('[CRAWLER ERROR] Error message:', error.message);
            console.error('[CRAWLER ERROR] Error stack:', error.stack);
        }

        let status = 500;
        let errorMessage = '爬取过程中发生未知错误';
        let errorDetails = '';

        if (
            error &&
            typeof error === 'object' &&
            'response' in error &&
            'message' in error
        ) {
            const axiosError = error as { response?: { status?: number; data?: unknown }; message: string };
            status = axiosError.response?.status || 500;
            
            if (axiosError.message.includes('timeout')) {
                errorMessage = '爬取超时，请检查URL或稍后再试。';
            } else if (axiosError.message.includes('ECONNREFUSED')) {
                errorMessage = '无法连接到目标服务器，请检查URL是否正确。';
            } else if (axiosError.message.includes('ENOTFOUND')) {
                errorMessage = '无法解析域名，请检查URL是否正确。';
            } else {
                errorMessage = axiosError.message;
            }
            
            // 添加响应数据详情（如果有）
            if (axiosError.response?.data) {
                errorDetails = JSON.stringify(axiosError.response.data).substring(0, 200);
            }
        } else if (error instanceof Error) {
            if (error.message.includes('timeout')) {
                errorMessage = '爬取超时，请检查URL或稍后再试。';
            } else if (error.message.includes('ECONNREFUSED')) {
                errorMessage = '无法连接到目标服务器，请检查URL是否正确。';
            } else if (error.message.includes('ENOTFOUND')) {
                errorMessage = '无法解析域名，请检查URL是否正确。';
            } else {
                errorMessage = error.message;
            }
            errorDetails = error.stack?.substring(0, 500) || '';
        } else {
            errorDetails = String(error).substring(0, 500);
        }

        // 返回详细的错误信息
        return NextResponse.json(
            { 
                message: `爬取失败: ${errorMessage}`,
                details: errorDetails || undefined,
                error: process.env.NODE_ENV === 'development' ? errorDetails : undefined
            },
            { status: status }
        );
    }
}
