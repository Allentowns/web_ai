import { NextResponse } from 'next/server';
import axios from 'axios';
import * as cheerio from 'cheerio';

const ALLOWED_PROTOCOLS = ['http:', 'https:'];
const DASH_SCOPE_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const MODEL = 'Moonshot-Kimi-K2-Instruct';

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

// 清理文本：移除控制字符、乱码和特殊字符，减少不必要的换行以节省token
function cleanText(text: string): string {
    if (!text) return '';
    
    // 移除控制字符（除了换行符、制表符）
    let cleaned = text.replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F-\x9F]/g, '');
    
    // 移除零宽字符
    cleaned = cleaned.replace(/[\u200B-\u200D\uFEFF]/g, '');
    
    // 规范化空白字符：多个空格合并为一个
    cleaned = cleaned.replace(/[ \t]+/g, ' ');
    
    // 移除行首行尾空白，并移除空行（只包含空白字符的行）
    cleaned = cleaned.split('\n')
        .map(line => line.trim())
        .filter(line => line.length > 0)  // 移除空行
        .join('\n');
    
    // 将多个连续换行减少为单个换行（最多保留一个换行作为段落分隔）
    cleaned = cleaned.replace(/\n{2,}/g, '\n');
    
    // 移除明显的乱码模式（连续的非ASCII字符但不包含常见的中文、日文、韩文等）
    // 保留常见语言字符：中文、日文、韩文、阿拉伯文、拉丁文等
    cleaned = cleaned.replace(/[^\x20-\x7E\u00A0-\uFFFF\n\r\t]/g, '');
    
    return cleaned.trim();
}

// 安全提取文本：确保编码正确
function safeExtractText($: cheerio.Root, selector: string): string {
    try {
        const text = $(selector).text() || '';
        return cleanText(text);
    } catch (error) {
        console.error(`[ANALYZE] Error extracting text from ${selector}:`, error);
        return '';
    }
}

// 检测URL是否为PDF
function isPdfUrl(url: string): boolean {
    try {
        const urlObj = new URL(url);
        const pathname = urlObj.pathname.toLowerCase();
        return pathname.endsWith('.pdf') || pathname.includes('.pdf');
    } catch {
        return false;
    }
}

// 爬取单个URL并提取内容
async function crawlUrl(url: string): Promise<{
    url: string;
    title: string;
    content: string;
    links: string[];
    metadata: Record<string, string>;
}> {
    try {
        // 先发送HEAD请求检测Content-Type（如果是PDF，直接返回）
        const isPdf = isPdfUrl(url);
        
        // 添加随机延迟，模拟人类行为
        const delay = getRandomDelay(300, 1500);
        await sleep(delay);

        // 生成动态请求头
        const urlObj = new URL(url);
        const headers: Record<string, string> = {
            'User-Agent': getRandomUserAgent(),
            'Accept': isPdf 
                ? 'application/pdf,application/octet-stream,*/*'
                : 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
            'Accept-Language': 'zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7',
            'Accept-Encoding': 'gzip, deflate, br',
            'Accept-Charset': 'UTF-8',
            'Connection': 'keep-alive',
            'Upgrade-Insecure-Requests': '1',
            'Sec-Fetch-Dest': isPdf ? 'document' : 'document',
            'Sec-Fetch-Mode': 'navigate',
            'Sec-Fetch-Site': 'none',
            'Sec-Fetch-User': '?1',
            'Cache-Control': 'max-age=0',
            'Referer': urlObj.origin, // 添加Referer避免防盗链
            'DNT': '1',
        };

        // 如果是PDF，不使用br压缩（可能导致问题）
        if (isPdf) {
            headers['Accept-Encoding'] = 'identity';
        }

        // 如果是PDF URL，使用arraybuffer方式获取
        // 增加超时时间到30秒，确保大页面有足够时间加载
        const response = await axios.get(url, {
            headers,
            timeout: 30000,  // 增加到30秒，避免超时导致内容不完整
            maxRedirects: 5,
            responseType: isPdf ? 'arraybuffer' : 'text',
            validateStatus: (status) => status < 500, // 接受400-499状态码
        });

        // 检查Content-Type
        const contentType = response.headers['content-type'] || '';
        const isPdfContent = contentType.includes('application/pdf') || 
                            contentType.includes('application/octet-stream') ||
                            isPdf;

        // 如果是PDF或其他二进制文件
        if (isPdfContent) {
            let buffer: Buffer;
            if (Buffer.isBuffer(response.data)) {
                buffer = response.data;
            } else if (response.data instanceof ArrayBuffer) {
                buffer = Buffer.from(response.data);
            } else {
                // 尝试其他方式转换
                buffer = Buffer.from(response.data as ArrayLike<number>);
            }
            const fileSize = buffer.length;
            
            // 验证确实是PDF（检查文件头）
            const isActualPdf = buffer.length >= 4 && buffer.slice(0, 4).toString() === '%PDF';
            
            if (!isActualPdf) {
                return {
                    url,
                    title: `PDF文件（未验证）: ${url.split('/').pop() || 'document.pdf'}`,
                    content: `文件类型: PDF（疑似）\n文件大小: ${(fileSize / 1024).toFixed(2)} KB\nURL: ${url}\n⚠ Content-Type为PDF但未检测到PDF文件头，可能不是有效的PDF文件。`,
                    links: [],
                    metadata: {
                        'content-type': contentType,
                        'file-size': `${fileSize} bytes`,
                        'file-type': 'PDF (unverified)',
                        'verified': 'false',
                    },
                };
            }
            
            // 使用pdf-parse解析PDF（动态导入避免构建问题）
            try {
                // 动态导入 pdf-parse
                let pdfParseModule;
                try {
                    // @ts-expect-error - pdf-parse 没有类型定义
                    pdfParseModule = await import('pdf-parse');
                } catch (importError) {
                    console.error(`[ANALYZE] Failed to import pdf-parse:`, importError);
                    throw new Error(`无法导入 pdf-parse 模块: ${importError instanceof Error ? importError.message : '未知错误'}`);
                }
                
                const pdfParse = pdfParseModule.default || pdfParseModule;
                if (!pdfParse) {
                    throw new Error('pdf-parse 模块导入成功但未找到默认导出');
                }
                
                const pdfData = await pdfParse(buffer);
                
                // 提取PDF信息
                const pdfTitle = pdfData.info?.Title || url.split('/').pop() || 'document.pdf';
                const pdfPages = pdfData.numpages || 0;
                const pdfText = pdfData.text || '';
                
                // 清理PDF文本
                const cleanedText = cleanText(pdfText);
                
                // 构建内容
                const contentParts: string[] = [
                    `文件类型: PDF`,
                    `文件大小: ${(fileSize / 1024).toFixed(2)} KB`,
                    `页数: ${pdfPages}`,
                    `URL: ${url}`,
                    '',
                ];
                
                if (pdfData.info) {
                    contentParts.push('=== PDF元数据 ===');
                    if (pdfData.info.Title) contentParts.push(`标题: ${pdfData.info.Title}`);
                    if (pdfData.info.Author) contentParts.push(`作者: ${pdfData.info.Author}`);
                    if (pdfData.info.Subject) contentParts.push(`主题: ${pdfData.info.Subject}`);
                    if (pdfData.info.Creator) contentParts.push(`创建工具: ${pdfData.info.Creator}`);
                    if (pdfData.info.Producer) contentParts.push(`生成工具: ${pdfData.info.Producer}`);
                    if (pdfData.info.CreationDate) contentParts.push(`创建日期: ${pdfData.info.CreationDate}`);
                    if (pdfData.info.ModDate) contentParts.push(`修改日期: ${pdfData.info.ModDate}`);
                    contentParts.push('');
                }
                
                contentParts.push('=== PDF文本内容 ===');
                if (cleanedText.length > 0) {
                    // 限制文本长度，避免过长
                    const maxLength = 50000;
                    if (cleanedText.length > maxLength) {
                        contentParts.push(cleanedText.substring(0, maxLength));
                        contentParts.push(`\n[文本已截断，总长度: ${cleanedText.length} 字符]`);
                    } else {
                        contentParts.push(cleanedText);
                    }
                } else {
                    contentParts.push('（未提取到文本内容，可能是扫描版PDF或受保护的PDF）');
                }
                
                return {
                    url,
                    title: pdfTitle,
                    content: contentParts.join('\n'),
                    links: [],
                    metadata: {
                        'content-type': contentType,
                        'file-size': `${fileSize} bytes`,
                        'file-type': 'PDF',
                        'pages': `${pdfPages}`,
                        'text-length': `${cleanedText.length}`,
                        'has-text': cleanedText.length > 0 ? 'true' : 'false',
                        'verified': 'true',
                        ...(pdfData.info || {}),
                    },
                };
            } catch (pdfError) {
                console.error(`[ANALYZE] PDF parsing error for ${url}:`, pdfError);
                const errorMessage = pdfError instanceof Error ? pdfError.message : '未知错误';
                const isImportError = errorMessage.includes('无法导入') || errorMessage.includes('Cannot find module');
                
                return {
                    url,
                    title: `PDF文件（解析失败）: ${url.split('/').pop() || 'document.pdf'}`,
                    content: `文件类型: PDF\n文件大小: ${(fileSize / 1024).toFixed(2)} KB\nURL: ${url}\n\nPDF解析失败: ${errorMessage}\n\n${isImportError ? '⚠ 模块导入失败，请检查：\n- 是否已运行 npm install 安装 pdf-parse\n- node_modules 中是否存在 pdf-parse 目录\n- 服务器是否已重启' : '可能的原因：\n- PDF文件已损坏\n- PDF文件受密码保护\n- PDF文件格式不支持\n- 文件过大或内存不足'}`,
                    links: [],
                    metadata: {
                        'content-type': contentType,
                        'file-size': `${fileSize} bytes`,
                        'file-type': 'PDF',
                        'verified': 'true',
                        'parse-error': errorMessage,
                        'is-import-error': isImportError ? 'true' : 'false',
                    },
                };
            }
        }

        // 处理HTML内容
        let html: string;
        let dataBuffer: Buffer;
        
        if (typeof response.data === 'string') {
            // 如果已经是字符串，先转换为Buffer检查
            dataBuffer = Buffer.from(response.data, 'binary');
            html = response.data;
            
            // 记录响应大小，用于调试
            console.log(`[ANALYZE] Received HTML response for ${url}, length: ${html.length} chars`);
        } else if (Buffer.isBuffer(response.data)) {
            dataBuffer = response.data;
            html = response.data.toString('utf-8');
            console.log(`[ANALYZE] Received buffer response for ${url}, size: ${dataBuffer.length} bytes, converted to ${html.length} chars`);
        } else {
            // 其他类型，尝试转换
            dataBuffer = Buffer.from(JSON.stringify(response.data));
            html = JSON.stringify(response.data);
            console.warn(`[ANALYZE] Unexpected response type for ${url}, converting to string`);
        }
        
        // 检查HTML内容是否完整（基本的完整性检查）
        if (html.length < 100) {
            console.warn(`[ANALYZE] Very short HTML content for ${url} (${html.length} chars), may be incomplete`);
        }
        
        // 检查是否包含基本的HTML结构
        const hasHtmlTag = html.includes('<html') || html.includes('<HTML');
        const hasBodyTag = html.includes('<body') || html.includes('<BODY');
        if (!hasHtmlTag && !hasBodyTag) {
            console.warn(`[ANALYZE] HTML content for ${url} may not have proper structure (no html/body tags found)`);
        }
        
        // 检测二进制文件（通过检查文件头）
        const fileHeader = dataBuffer.slice(0, 8);
        
        // PDF文件头检测（即使Content-Type不是PDF，也尝试解析）
        if (fileHeader.slice(0, 4).toString() === '%PDF') {
            try {
                // 动态导入 pdf-parse
                let pdfParseModule;
                try {
                    // @ts-expect-error - pdf-parse 没有类型定义
                    pdfParseModule = await import('pdf-parse');
                } catch (importError) {
                    console.error(`[ANALYZE] Failed to import pdf-parse (by header):`, importError);
                    throw new Error(`无法导入 pdf-parse 模块: ${importError instanceof Error ? importError.message : '未知错误'}`);
                }
                
                const pdfParse = pdfParseModule.default || pdfParseModule;
                if (!pdfParse) {
                    throw new Error('pdf-parse 模块导入成功但未找到默认导出');
                }
                
                const pdfData = await pdfParse(dataBuffer);
                
                const pdfTitle = pdfData.info?.Title || url.split('/').pop() || 'document.pdf';
                const pdfPages = pdfData.numpages || 0;
                const pdfText = pdfData.text || '';
                const cleanedText = cleanText(pdfText);
                
                const contentParts: string[] = [
                    `文件类型: PDF（通过文件头检测）`,
                    `文件大小: ${(dataBuffer.length / 1024).toFixed(2)} KB`,
                    `页数: ${pdfPages}`,
                    `URL: ${url}`,
                    `Content-Type: ${contentType || '未设置'}`,
                    '',
                ];
                
                if (pdfData.info) {
                    contentParts.push('=== PDF元数据 ===');
                    if (pdfData.info.Title) contentParts.push(`标题: ${pdfData.info.Title}`);
                    if (pdfData.info.Author) contentParts.push(`作者: ${pdfData.info.Author}`);
                    if (pdfData.info.Subject) contentParts.push(`主题: ${pdfData.info.Subject}`);
                    contentParts.push('');
                }
                
                contentParts.push('=== PDF文本内容 ===');
                if (cleanedText.length > 0) {
                    const maxLength = 50000;
                    if (cleanedText.length > maxLength) {
                        contentParts.push(cleanedText.substring(0, maxLength));
                        contentParts.push(`\n[文本已截断，总长度: ${cleanedText.length} 字符]`);
                    } else {
                        contentParts.push(cleanedText);
                    }
                } else {
                    contentParts.push('（未提取到文本内容，可能是扫描版PDF或受保护的PDF）');
                }
                
                return {
                    url,
                    title: pdfTitle,
                    content: contentParts.join('\n'),
                    links: [],
                    metadata: {
                        'content-type': contentType || 'application/pdf (detected by header)',
                        'file-size': `${dataBuffer.length} bytes`,
                        'file-type': 'PDF',
                        'pages': `${pdfPages}`,
                        'text-length': `${cleanedText.length}`,
                        'has-text': cleanedText.length > 0 ? 'true' : 'false',
                        'verified': 'true',
                        ...(pdfData.info || {}),
                    },
                };
            } catch (pdfError) {
                console.error(`[ANALYZE] PDF parsing error (detected by header) for ${url}:`, pdfError);
                const errorMessage = pdfError instanceof Error ? pdfError.message : '未知错误';
                const isImportError = errorMessage.includes('无法导入') || errorMessage.includes('Cannot find module');
                
                return {
                    url,
                    title: `PDF文件（解析失败）: ${url.split('/').pop() || 'document.pdf'}`,
                    content: `文件类型: PDF（通过文件头检测）\n文件大小: ${(dataBuffer.length / 1024).toFixed(2)} KB\nURL: ${url}\nContent-Type: ${contentType || '未设置'}\n\nPDF解析失败: ${errorMessage}\n\n${isImportError ? '⚠ 模块导入失败，请检查：\n- 是否已运行 npm install 安装 pdf-parse\n- node_modules 中是否存在 pdf-parse 目录\n- 服务器是否已重启' : '可能的原因：\n- PDF文件已损坏\n- PDF文件受密码保护\n- PDF文件格式不支持\n- 文件过大或内存不足'}`,
                    links: [],
                    metadata: {
                        'content-type': contentType || 'application/pdf (detected by header)',
                        'file-size': `${dataBuffer.length} bytes`,
                        'file-type': 'PDF',
                        'verified': 'true',
                        'parse-error': errorMessage,
                        'is-import-error': isImportError ? 'true' : 'false',
                    },
                };
            }
        }
        
        // 检查是否包含大量二进制字符（不可打印字符超过一定比例）
        let binaryCharCount = 0;
        const sampleSize = Math.min(1000, dataBuffer.length);
        for (let i = 0; i < sampleSize; i++) {
            const charCode = dataBuffer[i];
            // 检查是否为控制字符（除了常见的空白字符）
            if (charCode < 32 && charCode !== 9 && charCode !== 10 && charCode !== 13) {
                binaryCharCount++;
            }
        }
        
        // 如果超过30%是不可打印字符，可能是二进制文件
        if (binaryCharCount / sampleSize > 0.3) {
            return {
                url,
                title: `二进制文件: ${url.split('/').pop() || 'file'}`,
                content: `文件类型: 二进制文件（疑似）\n文件大小: ${(dataBuffer.length / 1024).toFixed(2)} KB\nURL: ${url}\nContent-Type: ${contentType}\n\n注意: 检测到大量二进制数据，可能是PDF、图片或其他二进制文件。无法直接提取文本内容。`,
                links: [],
                metadata: {
                    'content-type': contentType || 'unknown',
                    'file-size': `${dataBuffer.length} bytes`,
                    'file-type': 'Binary',
                },
            };
        }
        
        // 检查是否是有效的HTML（不是二进制数据）
        if (html.length > 0 && (html.charCodeAt(0) === 0xFFFE || html.charCodeAt(0) === 0xFEFF)) {
            // BOM标记，移除
            html = html.slice(1);
        }
        
        const $ = cheerio.load(html, {
            decodeEntities: true,
            normalizeWhitespace: false,
        });

        // 提取标题（清理文本）
        const title = cleanText(
            safeExtractText($, 'title') || 
            safeExtractText($, 'h1') || 
            '无标题'
        );

        // 提取元数据（清理文本）
        const metadata: Record<string, string> = {};
        $('meta').each((_, el) => {
            const name = $(el).attr('name') || $(el).attr('property');
            const content = $(el).attr('content');
            if (name && content) {
                metadata[name] = cleanText(content);
            }
        });

        // 移除script、style等无用标签，但保留body中的所有其他内容
        $('script, style, noscript, iframe, embed, object, svg').remove();
        
        // 提取body中的所有文本内容（去除HTML标签但保留所有文本信息）
        // 先获取body元素
        let bodyElement = $('body');
        
        // 检查body元素是否存在
        if (bodyElement.length === 0) {
            console.warn(`[ANALYZE] No body element found for ${url}, using html as fallback`);
            bodyElement = $('html');
        }
        
        // 提取所有链接（在处理body内容之前先提取）
        const links: string[] = [];
        $('a[href]').each((_, el) => {
            const href = $(el).attr('href');
            if (href) {
                try {
                    const absoluteUrl = new URL(href, url).href;
                    if (ALLOWED_PROTOCOLS.includes(new URL(absoluteUrl).protocol)) {
                        links.push(absoluteUrl);
                    }
                } catch {
                    // 忽略无效URL
                }
            }
        });

        // 提取body中的所有文本内容
        // 使用text()方法会自动去除所有HTML标签，只保留文本内容
        let bodyText = bodyElement.text() || '';
        
        // 记录原始文本长度（清理前）
        const rawTextLength = bodyText.length;
        
        // 如果文本为空或过短，尝试其他提取方法
        if (bodyText.length === 0 || bodyText.trim().length < 10) {
            console.warn(`[ANALYZE] Empty or very short body text for ${url} (length: ${bodyText.length}), trying alternative extraction`);
            // 尝试直接从html提取
            const htmlText = $('html').text() || '';
            if (htmlText.length > bodyText.length) {
                bodyText = htmlText;
                console.log(`[ANALYZE] Using html text instead, length: ${htmlText.length}`);
            }
            
            // 如果还是空或很短，尝试提取所有可见文本元素
            if (bodyText.length < 100) {
                const allTextParts: string[] = [];
                $('*').each((_, el) => {
                    const text = $(el).text();
                    if (text && text.trim().length > 0) {
                        // 避免重复添加（如果父元素已经包含子元素的文本）
                        const $el = $(el);
                        const hasChildren = $el.children().length > 0;
                        if (!hasChildren || text.length > 50) {
                            allTextParts.push(text.trim());
                        }
                    }
                });
                if (allTextParts.length > 0) {
                    bodyText = allTextParts.join(' ');
                    console.log(`[ANALYZE] Using alternative extraction method, found ${allTextParts.length} text parts`);
                }
            }
        }
        
        // 清理文本内容
        const cleanedBodyText = cleanText(bodyText);
        const cleanedTextLength = cleanedBodyText.length;
        
        // 记录文本提取信息（用于调试）
        console.log(`[ANALYZE] URL: ${url}`);
        console.log(`[ANALYZE] Raw text length: ${rawTextLength}, Cleaned text length: ${cleanedTextLength}`);
        if (rawTextLength > 0 && cleanedTextLength < rawTextLength * 0.5) {
            console.warn(`[ANALYZE] Significant text reduction for ${url}: ${rawTextLength} -> ${cleanedTextLength} (${((1 - cleanedTextLength/rawTextLength) * 100).toFixed(1)}% reduction)`);
        }
        if (cleanedTextLength === 0) {
            console.error(`[ANALYZE] No text extracted for ${url}! This may indicate a problem.`);
        }
        
        bodyText = cleanedBodyText;

        // 组合内容（尽可能多地保留完整信息）
        const contentParts: string[] = [
            `标题: ${title}`,
            '',
            '=== 元数据 ===',
            ...Object.entries(metadata)
                .filter(([k, v]) => k && v && v.length > 0)
                .map(([k, v]) => `${k}: ${v}`),
            '',
            '=== 网页完整内容（Body）===',
            bodyText,
            '',
        ];
        
        if (links.length > 0) {
            contentParts.push('=== 链接列表（前100个）===');
            contentParts.push(...links.slice(0, 100).map((link, i) => `${i + 1}. ${link}`));
            contentParts.push('');
        }

        // 最终清理：移除过多的连续空行和确保格式正确，减少token消耗
        const finalContent = contentParts
            .filter(part => part !== null && part !== undefined && part !== '')
            .join('\n')
            .replace(/\n{3,}/g, '\n\n')  // 多个连续换行减少为最多2个
            .replace(/\n{2,}/g, '\n')   // 最终只保留单个换行，减少token
            .trim();

        return {
            url,
            title,
            content: finalContent,
            links: links.slice(0, 100),
            metadata,
        };
    } catch (error) {
        console.error(`[ANALYZE] Failed to crawl ${url}:`, error);
        return {
            url,
            title: '爬取失败',
            content: `错误: ${cleanText(error instanceof Error ? error.message : '未知错误')}`,
            links: [],
            metadata: {},
        };
    }
}

// 数据清洗：生成txt文档
function generateTxtDocument(urlData: Array<{
    url: string;
    title: string;
    content: string;
    links: string[];
    metadata: Record<string, string>;
}>): string {
    const lines: string[] = [];
    
    lines.push('='.repeat(80));
    lines.push('URL 集合数据清洗结果');
    lines.push(`生成时间: ${new Date().toLocaleString('zh-CN')}`);
    lines.push(`URL数量: ${urlData.length}`);
    lines.push('='.repeat(80));
    lines.push('');

    urlData.forEach((data, index) => {
        lines.push('─'.repeat(80));
        lines.push(`URL ${index + 1}/${urlData.length}: ${data.url}`);
        lines.push('─'.repeat(80));
        lines.push('');
        lines.push(data.content);
        lines.push('');
        lines.push('');
    });

    lines.push('='.repeat(80));
    lines.push('数据清洗完成');
    lines.push('='.repeat(80));

    return lines.join('\n');
}

// 调用OpenAI API
async function callOpenAI(
    apiKey: string,
    prompt: string,
    content: string
): Promise<string> {
    try {
        const response = await axios.post(
            `${DASH_SCOPE_BASE_URL}/chat/completions`,
            {
                model: MODEL,
                messages: [
                    {
                        role: 'system',
                        content: '你是一个专业的内容分析助手，擅长总结和分析网页内容。',
                    },
                    {
                        role: 'user',
                        content: `${prompt}\n\n请分析以下内容：\n\n${content}`,
                    },
                ],
                temperature: 0.7,
                max_tokens: 4000,
            },
            {
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                },
                timeout: 60000,
            }
        );

        return response.data.choices[0]?.message?.content || '未获取到分析结果';
    } catch (error: unknown) {
        console.error('[ANALYZE] OpenAI API error:', error);
        if (axios.isAxiosError(error)) {
            const errorMsg = error.response?.data?.error?.message || error.message;
            throw new Error(`OpenAI API 调用失败: ${errorMsg}`);
        }
        throw new Error('OpenAI API 调用失败: 未知错误');
    }
}

export async function POST(request: Request) {
    try {
        const body = await request.json();
        const { urls, apiKey, prompt } = body;

        // 输入验证
        if (!urls || !Array.isArray(urls) || urls.length === 0) {
            return NextResponse.json(
                { message: 'URL列表不能为空。' },
                { status: 400 }
            );
        }

        if (!apiKey || typeof apiKey !== 'string' || apiKey.trim() === '') {
            return NextResponse.json(
                { message: 'API Key 不能为空。' },
                { status: 400 }
            );
        }

        if (!prompt || typeof prompt !== 'string' || prompt.trim() === '') {
            return NextResponse.json(
                { message: '提示词不能为空。' },
                { status: 400 }
            );
        }

        // 限制URL数量，避免请求过多
        const urlsToProcess = urls.slice(0, 20);

        console.log(`[ANALYZE] Starting analysis for ${urlsToProcess.length} URLs`);

        // 步骤1: 爬取所有URL
        const urlData: Array<{
            url: string;
            title: string;
            content: string;
            links: string[];
            metadata: Record<string, string>;
        }> = [];

        // 并发爬取，但限制并发数
        const batchSize = 5;
        const minWaitTime = 5000; // 最短等待时间：5秒
        for (let i = 0; i < urlsToProcess.length; i += batchSize) {
            const batch = urlsToProcess.slice(i, i + batchSize);
            const batchNumber = Math.floor(i / batchSize) + 1;
            const totalBatches = Math.ceil(urlsToProcess.length / batchSize);
            
            console.log(`[ANALYZE] Processing batch ${batchNumber}/${totalBatches} with ${batch.length} URLs:`, batch);
            
            // 启动所有爬取任务（立即开始执行）
            const crawlPromises = batch.map((url, index) => {
                console.log(`[ANALYZE] Starting crawl for URL ${index + 1}/${batch.length}: ${url}`);
                return crawlUrl(url).then(result => {
                    const contentLength = result.content.length;
                    console.log(`[ANALYZE] Completed crawl for ${url}, content length: ${contentLength} chars`);
                    if (contentLength < 100) {
                        console.warn(`[ANALYZE] Warning: Very short content for ${url} (${contentLength} chars)`);
                    }
                    return result;
                }).catch(error => {
                    console.error(`[ANALYZE] Error crawling ${url}:`, error);
                    return {
                        url,
                        title: '爬取失败',
                        content: `错误: ${error instanceof Error ? error.message : '未知错误'}`,
                        links: [],
                        metadata: {},
                    };
                });
            });
            
            // 创建最小等待时间的Promise
            const minWaitPromise = sleep(minWaitTime);
            
            // 同时等待所有爬取任务完成和最小等待时间
            // Promise.all 会等待所有Promise完成，取最长时间
            const startTime = Date.now();
            const [batchResults] = await Promise.all([
                Promise.all(crawlPromises),  // 等待所有爬取完成
                minWaitPromise               // 等待至少5秒
            ]);
            const elapsedTime = Date.now() - startTime;
            
            console.log(`[ANALYZE] Batch ${batchNumber} completed in ${elapsedTime}ms`);
            
            // 验证结果完整性
            batchResults.forEach((result, index) => {
                if (!result || !result.content) {
                    console.error(`[ANALYZE] Invalid result for URL ${batch[index]}:`, result);
                } else if (result.content.length < 50) {
                    console.warn(`[ANALYZE] Short content for URL ${batch[index]}: ${result.content.length} chars`);
                }
            });
            
            // 获取爬取结果
            urlData.push(...batchResults);
        }

        // 步骤2: 数据清洗，生成txt文档
        const txtDocument = generateTxtDocument(urlData);

        // 步骤3: 调用OpenAI API
        // 不做任何截断，直接使用全部内容
        const contentForAI = txtDocument;

        console.log(`[ANALYZE] Calling OpenAI API with content length: ${contentForAI.length}`);
        const aiAnalysis = await callOpenAI(apiKey, prompt, contentForAI);

        return NextResponse.json({
            success: true,
            analysis: aiAnalysis,
            txtDocument: txtDocument.substring(0, 50000), // 只返回前50000字符给前端
            fullTxtLength: txtDocument.length,
            urlCount: urlData.length,
            urlTitles: urlData.map(d => ({ url: d.url, title: d.title })),
        });

    } catch (error: unknown) {
        console.error('[ANALYZE ERROR]', error);

        let errorMessage = '分析过程中发生未知错误';
        if (error instanceof Error) {
            errorMessage = error.message;
        }

        return NextResponse.json(
            { message: errorMessage },
            { status: 500 }
        );
    }
}

