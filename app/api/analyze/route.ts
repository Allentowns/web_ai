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

// 清理文本：移除控制字符、乱码和特殊字符
function cleanText(text: string): string {
    if (!text) return '';
    
    // 移除控制字符（除了换行符、制表符）
    let cleaned = text.replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F-\x9F]/g, '');
    
    // 移除零宽字符
    cleaned = cleaned.replace(/[\u200B-\u200D\uFEFF]/g, '');
    
    // 规范化空白字符：多个空格合并为一个，保留换行
    cleaned = cleaned.replace(/[ \t]+/g, ' ');
    cleaned = cleaned.replace(/\n{3,}/g, '\n\n');
    
    // 移除行首行尾空白
    cleaned = cleaned.split('\n').map(line => line.trim()).join('\n');
    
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
        const response = await axios.get(url, {
            headers,
            timeout: 15000,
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
        } else if (Buffer.isBuffer(response.data)) {
            dataBuffer = response.data;
            html = response.data.toString('utf-8');
        } else {
            // 其他类型，尝试转换
            dataBuffer = Buffer.from(JSON.stringify(response.data));
            html = JSON.stringify(response.data);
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

        // 提取主要内容（移除script、style等）
        $('script, style, noscript, iframe, embed, object, svg').remove();
        
        // 提取文本内容（使用清理函数）
        const bodyText = safeExtractText($, 'body');
        const mainContent = safeExtractText($, 'main') || 
                           safeExtractText($, 'article') || 
                           safeExtractText($, '.content') || 
                           safeExtractText($, '#content') || 
                           bodyText;
        
        // 提取所有链接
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

        // 提取结构化内容（清理文本）
        const headings: string[] = [];
        $('h1, h2, h3, h4, h5, h6').each((_, el) => {
            const text = cleanText($(el).text());
            if (text && text.length > 0) {
                headings.push(text);
            }
        });

        const paragraphs: string[] = [];
        $('p').each((_, el) => {
            const text = cleanText($(el).text());
            if (text && text.length > 10) {
                paragraphs.push(text);
            }
        });
        
        // 提取列表内容
        const listItems: string[] = [];
        $('li').each((_, el) => {
            const text = cleanText($(el).text());
            if (text && text.length > 5) {
                listItems.push(text);
            }
        });

        // 提取表格内容（保留表格结构）
        const tableData: string[] = [];
        $('table').each((_, tableEl) => {
            const tableRows: string[] = [];
            $(tableEl).find('tr').each((_, rowEl) => {
                const cells: string[] = [];
                $(rowEl).find('td, th').each((_, cellEl) => {
                    const cellText = cleanText($(cellEl).text());
                    if (cellText && cellText.length > 0) {
                        cells.push(cellText);
                    }
                });
                if (cells.length > 0) {
                    // 使用制表符分隔单元格，保持表格结构
                    tableRows.push(cells.join('\t'));
                }
            });
            if (tableRows.length > 0) {
                tableData.push(...tableRows);
            }
        });

        // 组合内容（确保所有文本都已清理）
        const contentParts: string[] = [
            `标题: ${title}`,
            '',
            '=== 元数据 ===',
            ...Object.entries(metadata)
                .filter(([k, v]) => k && v && v.length > 0)
                .map(([k, v]) => `${k}: ${v}`),
            '',
        ];
        
        if (headings.length > 0) {
            contentParts.push('=== 标题层级 ===');
            contentParts.push(...headings.slice(0, 30).map((h, i) => `${i + 1}. ${h}`));
            contentParts.push('');
        }
        
        if (paragraphs.length > 0) {
            contentParts.push('=== 段落内容 ===');
            contentParts.push(...paragraphs.slice(0, 50).map((p, i) => `${i + 1}. ${p}`));
            contentParts.push('');
        }
        
        if (listItems.length > 0) {
            contentParts.push('=== 列表内容 ===');
            contentParts.push(...listItems.slice(0, 30).map((li, i) => `${i + 1}. ${li}`));
            contentParts.push('');
        }
        
        if (tableData.length > 0) {
            contentParts.push('=== 表格内容 ===');
            // 表格数据使用制表符分隔，可以直接导入Excel
            contentParts.push(...tableData.slice(0, 100)); // 限制最多100行
            contentParts.push('');
        }
        
        // 清理后的主要内容（限制长度）
        const cleanedMainContent = cleanText(mainContent);
        if (cleanedMainContent.length > 0) {
            contentParts.push('=== 主要文本内容 ===');
            contentParts.push(cleanedMainContent.substring(0, 5000));
            contentParts.push('');
        }
        
        if (links.length > 0) {
            contentParts.push('=== 链接列表（前100个）===');
            contentParts.push(...links.slice(0, 100).map((link, i) => `${i + 1}. ${link}`));
        }
        
        // 最终清理：移除空行和确保格式正确
        const finalContent = contentParts
            .filter(part => part !== null && part !== undefined)
            .join('\n')
            .replace(/\n{4,}/g, '\n\n\n'); // 最多3个连续换行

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
        for (let i = 0; i < urlsToProcess.length; i += batchSize) {
            const batch = urlsToProcess.slice(i, i + batchSize);
            const batchResults = await Promise.all(batch.map(url => crawlUrl(url)));
            urlData.push(...batchResults);
        }

        // 步骤2: 数据清洗，生成txt文档
        const txtDocument = generateTxtDocument(urlData);

        // 步骤3: 调用OpenAI API
        // 如果内容太长，截取前30000字符（保留足够的信息）
        const contentForAI = txtDocument.length > 30000 
            ? txtDocument.substring(0, 30000) + '\n\n[内容已截断...]'
            : txtDocument;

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

