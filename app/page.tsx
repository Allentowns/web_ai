'use client';

import { useState, useMemo } from 'react';

// 定义返回数据的类型
interface CrawlResult {
    success: boolean;
    urls: string[];
    totalUrls: number;
    layers: {
        layer: number;
        urls: string[];
        count: number;
    }[];
    message?: string;
}

interface AnalyzeResult {
    success: boolean;
    analysis: string;
    txtDocument: string;
    fullTxtLength: number;
    urlCount: number;
    urlTitles: Array<{ url: string; title: string }>;
    message?: string;
}

export default function CrawlerPage() {
    const [startUrl, setStartUrl] = useState('');
    const [depth, setDepth] = useState(1);
    const [keyword, setKeyword] = useState('');
    const [result, setResult] = useState<CrawlResult | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [selectedUrls, setSelectedUrls] = useState<Set<string>>(new Set());
    const [searchKeyword, setSearchKeyword] = useState(''); // URL搜索关键字
    const [abortController, setAbortController] = useState<AbortController | null>(null); // 用于取消请求
    const [enableAntiCrawl, setEnableAntiCrawl] = useState(false); // 是否启用反爬虫措施
    
    // AI分析相关状态
    const [apiKey, setApiKey] = useState('sk-97e5be42e8ba40548a5f42b1eb6dac31');
    const [password, setPassword] = useState('');
    const [analysisMode, setAnalysisMode] = useState<'solution' | 'competitor'>('solution');
    
    // 解决方案分析提示词
    const solutionPrompt = `你是一位专业的数据分析师和技术文档专家。你的核心任务是将我提供的【解决方案案例文本集合】进行深度阅读和结构化提炼。

请严格按照以下五个维度，为每一个独立的解决方案总结信息，并以 **可导入excel的文本** 的形式输出结果。确保表格中的每一行代表一个独立的解决方案案例。

**请务必使用以下列名生成表格：**

1.  **解决方案名称/ID:** (识别该案例的唯一名称或编号)

2.  **主要对象/用户:** (该解决方案服务于谁？例如：中小型企业、医院运维部门、智能工厂)

3.  **核心特性:** (该方案最独特、最主要的 2-3 个技术或业务优势，使用精炼的短语描述)

4.  **关键部署细节:** (技术实施的关键步骤、环境要求、或架构特点，例如：私有云部署、基于K8s、需要API集成)

5.  **全部部署细节:** (全面涵盖所有实施相关的过程、例如资源要求、时间线、培训要求、或额外的集成工作)

6.  **主要涉及设备/技术栈:** (该方案依赖或集成了哪些硬件设备或软件技术？例如：AI摄像头、边缘计算盒子、Python/TensorFlow、SaaS平台)`;

    // 竞品参数分析提示词
    const competitorPrompt = `你是一位顶尖的竞品研究专家和数据建模师。你的核心任务是深入分析我提供的【竞品 Datasheet (数据表) 文本集合】。

请你跳脱出单个竞品文档的结构，全局性地识别所有文档中提及的**关键功能点、技术规格、独特卖点和重要参数**。这些点将作为最终表格的**行标题**。

最终输出必须是一个**Markdown 表格**，严格遵循以下结构要求：

1.  **第一列 (左侧):** 必须是标准化的**【功能点/规格项】**的汇总列表。

2.  **剩余列 (右侧):** 每一列代表一个独立的**【竞品/型号名称】**。

3.  **表格内容:** 填充到交叉格中的内容必须是该竞品在对应功能点上的**具体数值、状态、描述或支持情况**。
    * 如果功能点是量化规格（如：延迟），则填写数值和单位（如：5 ms）。
    * 如果功能点是特性（如：支持OTA更新），则填写"是/支持"或"否/未提及"。

**输出格式要求（功能矩阵）：**

| 功能点/规格项 (统一标准) | 竞品 A 名称 (型号) | 竞品 B 名称 (型号) | 竞品 C 名称 (型号) | ... |
| :--- | :--- | :--- | :--- | :--- |
| **【核心功能】** | | | | |
| (例如) AI 加速芯片 (TOPS) | 15 TOPS | 20 TOPS | N/A | |
| (例如) 操作系统支持 | Linux / Win11 | 仅限 Linux | Linux / Android | |
| **【硬件规格】** | | | | |
| (例如) 内存配置 (GB) | 8 GB | 16 GB | 8 GB | |
| (例如) 工作温度范围 | -20°C ~ 70°C | 0°C ~ 45°C | -40°C ~ 85°C | |
| **【连接与接口】** | | | | |
| (例如) 以太网端口数量 | 2 | 1 | 3 (PoE) | |
| (例如) 5G 支持 | 支持 | 否 | 需外接模块 | |`;

    const [prompt, setPrompt] = useState(solutionPrompt);
    const [analyzing, setAnalyzing] = useState(false);
    const [analyzeError, setAnalyzeError] = useState<string | null>(null);
    const [analyzeResult, setAnalyzeResult] = useState<AnalyzeResult | null>(null);
    
    // 动画相关状态
    const [flyingUrl, setFlyingUrl] = useState<string | null>(null);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!startUrl) {
            setError('请输入起始 URL。');
            return;
        }
        if (depth < 1 || depth > 10) {
            setError('爬取层数必须在 1-10 之间。');
            return;
        }
        if (!keyword) {
            setError('请输入关键字用于过滤。');
            return;
        }

        setLoading(true);
        setResult(null);
        setError(null);

        // 创建 AbortController 用于取消请求
        const controller = new AbortController();
        setAbortController(controller);

        try {
            // 调用我们创建的 Next.js API 路由
            const response = await fetch('/api/crawl', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ 
                    startUrl, 
                    depth, 
                    keyword,
                    enableAntiCrawl // 传递反爬虫选项
                }),
                signal: controller.signal, // 添加取消信号
            });

            // 先读取响应文本（Response 对象只能读取一次）
            const responseText = await response.text();
            
            // 检查响应状态
            if (!response.ok) {
                // 尝试解析错误消息
                let errorMessage = `HTTP错误: ${response.status} ${response.statusText}`;
                let errorDetails = '';
                
                if (responseText && responseText.trim()) {
                    try {
                        const errorData = JSON.parse(responseText);
                        errorMessage = errorData.message || errorMessage;
                        errorDetails = errorData.details || errorData.error || '';
                    } catch {
                        // 如果不是JSON，使用原始文本
                        errorMessage = responseText.substring(0, 200) || errorMessage;
                        errorDetails = responseText.substring(200, 500);
                    }
                }
                
                // 组合错误消息
                const fullErrorMessage = errorDetails 
                    ? `${errorMessage}\n\n详细信息:\n${errorDetails.substring(0, 500)}`
                    : errorMessage;
                
                throw new Error(fullErrorMessage);
            }

            // 检查响应是否为空
            if (!responseText || responseText.trim() === '') {
                throw new Error('服务器返回空响应，可能是请求被取消或服务器错误。');
            }

            // 检查 Content-Type
            const contentType = response.headers.get('content-type');
            if (contentType && !contentType.includes('application/json')) {
                throw new Error(`服务器返回了非JSON响应: ${responseText.substring(0, 100)}`);
            }

            // 安全地解析JSON
            let data;
            try {
                data = JSON.parse(responseText);
            } catch (parseError) {
                console.error('JSON解析错误:', parseError);
                console.error('响应内容:', responseText.substring(0, 500));
                throw new Error(`服务器返回了无效的JSON响应: ${parseError instanceof Error ? parseError.message : '未知错误'}`);
            }

            // 检查是否有错误消息
            if (data.message && !data.urls) {
                throw new Error(data.message);
            }

            setResult(data);
            // 重置选中状态
            setSelectedUrls(new Set());

        } catch (err: unknown) {
            // 检查是否是取消操作
            if (err instanceof Error && err.name === 'AbortError') {
                setError('爬取已取消。');
                setResult(null);
            } else {
            console.error('Frontend Error:', err);
                const errorMessage = err instanceof Error ? err.message : '请求后端 API 失败。';
                setError(errorMessage);
            }
        } finally {
            setLoading(false);
            setAbortController(null);
        }
    };

    // 对URL列表进行排序
    const sortedUrls = useMemo(() => {
        if (!result?.urls) return [];
        return [...result.urls].sort((a, b) => a.localeCompare(b));
    }, [result?.urls]);

    // 根据搜索关键字过滤URL列表
    const filteredUrls = useMemo(() => {
        if (!searchKeyword.trim()) {
            return sortedUrls;
        }
        const keyword = searchKeyword.toLowerCase();
        return sortedUrls.filter((url: string) => url.toLowerCase().includes(keyword));
    }, [sortedUrls, searchKeyword]);

    // 全选/取消全选（基于当前显示的URL）
    const handleSelectAll = (checked: boolean) => {
        if (checked) {
            const newSelected = new Set(selectedUrls);
            filteredUrls.forEach((url: string) => newSelected.add(url));
            setSelectedUrls(newSelected);
        } else {
            const newSelected = new Set(selectedUrls);
            filteredUrls.forEach((url: string) => newSelected.delete(url));
            setSelectedUrls(newSelected);
        }
    };

    // 切换单个URL的选中状态
    const handleToggleUrl = (url: string) => {
        const newSelected = new Set(selectedUrls);
        const wasSelected = newSelected.has(url);
        
        if (wasSelected) {
            newSelected.delete(url);
        } else {
            newSelected.add(url);
            // 触发飞行动画
            setFlyingUrl(url);
            setTimeout(() => {
                setFlyingUrl(null);
            }, 1000); // 动画持续1秒
        }
        setSelectedUrls(newSelected);
    };

    // 检查是否全选（基于当前显示的URL）
    const isAllSelected = filteredUrls.length > 0 && filteredUrls.every((url: string) => selectedUrls.has(url));
    const isIndeterminate = filteredUrls.some((url: string) => selectedUrls.has(url)) && !isAllSelected;

    // 停止爬取
    const handleStopCrawl = () => {
        if (abortController) {
            abortController.abort();
            setAbortController(null);
            setLoading(false);
        }
    };

    // 导出选中的URL（用于AI分析）
    const getSelectedUrls = () => {
        return Array.from(selectedUrls);
    };

    // 处理分析模式切换
    const handleAnalysisModeChange = (mode: 'solution' | 'competitor') => {
        setAnalysisMode(mode);
        setPrompt(mode === 'solution' ? solutionPrompt : competitorPrompt);
    };

    // 下载AI分析结果（只保留AI总结分析内容）
    const handleDownloadResult = (format: 'txt' | 'md' = 'txt') => {
        if (!analyzeResult) return;

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const modeText = analysisMode === 'solution' ? '解决方案分析' : '竞品参数分析';
        const filename = `AI分析结果_${modeText}_${timestamp}.${format}`;

        // 只保留AI分析结果的核心内容（去除所有元数据）
        const content = analyzeResult.analysis.trim();

        // 创建Blob并下载
        const blob = new Blob([content], { 
            type: format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8' 
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    // 下载清洗后的文本文档
    const handleDownloadTxtDocument = () => {
        if (!analyzeResult || !analyzeResult.txtDocument) return;

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const modeText = analysisMode === 'solution' ? '解决方案分析' : '竞品参数分析';
        const filename = `清洗后文本集合_${modeText}_${timestamp}.txt`;

        // 使用清洗后的文本文档内容
        const content = analyzeResult.txtDocument;

        // 创建Blob并下载
        const blob = new Blob([content], { 
            type: 'text/plain;charset=utf-8'
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    // AI分析处理
    const handleAnalyze = async () => {
        const selected = getSelectedUrls();
        if (selected.length === 0) {
            setAnalyzeError('请至少选择一个URL进行分析。');
            return;
        }
        if (!apiKey.trim()) {
            setAnalyzeError('请输入API Key。');
            return;
        }
        if (!password.trim()) {
            setAnalyzeError('请输入密码。');
            return;
        }
        if (password !== 'admin123') {
            setAnalyzeError('密码错误，无法进行分析。');
            return;
        }
        if (!prompt.trim()) {
            setAnalyzeError('请输入提示词。');
            return;
        }

        setAnalyzing(true);
        setAnalyzeError(null);
        setAnalyzeResult(null);

        try {
            const response = await fetch('/api/analyze', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    urls: selected,
                    apiKey: apiKey.trim(),
                    prompt: prompt.trim(),
                }),
            });

            // 先读取响应文本（Response 对象只能读取一次）
            const responseText = await response.text();

            // 检查响应状态
            if (!response.ok) {
                // 尝试解析错误消息
                let errorMessage = `HTTP错误: ${response.status} ${response.statusText}`;
                if (responseText && responseText.trim()) {
                    try {
                        const errorData = JSON.parse(responseText);
                        errorMessage = errorData.message || errorMessage;
                    } catch {
                        // 如果不是JSON，使用原始文本
                        errorMessage = responseText.substring(0, 200) || errorMessage;
                    }
                }
                throw new Error(errorMessage);
            }

            // 检查响应是否为空
            if (!responseText || responseText.trim() === '') {
                throw new Error('服务器返回空响应，可能是请求被取消或服务器错误。');
            }

            // 安全地解析JSON
            let data;
            try {
                data = JSON.parse(responseText);
            } catch (parseError) {
                console.error('JSON解析错误:', parseError);
                console.error('响应内容:', responseText.substring(0, 500));
                throw new Error(`服务器返回了无效的JSON响应: ${parseError instanceof Error ? parseError.message : '未知错误'}`);
            }

            // 检查是否有错误消息
            if (data.message && !data.analysis) {
                throw new Error(data.message || 'AI分析失败。');
            }

            setAnalyzeResult(data);
        } catch (err: unknown) {
            console.error('AI Analysis Error:', err);
            const errorMessage = err instanceof Error ? err.message : 'AI分析请求失败。';
            setAnalyzeError(errorMessage);
        } finally {
            setAnalyzing(false);
        }
    };

    return (
        <main className="flex min-h-screen flex-col items-center p-8 md:p-24 bg-gray-50">
            <div className="text-center mb-8">
                <h1 className="text-3xl font-bold mb-2 text-gray-800">
                    竞品官网案例/产品规格解析爬虫+AI工具流v1.40
            </h1>
                <p className="text-sm text-gray-500">
                    Author Tmy 2025/11/6{' '}
                    <a 
                        href="https://gitee.com/xiao-giao/my_tools" 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="text-blue-500 hover:text-blue-700 hover:underline"
                    >
                        gitee.com/xiao-giao/my_tools
                    </a>
                </p>
            </div>

            {/* 输入表单 */}
            <form onSubmit={handleSubmit} className="w-full max-w-2xl mb-8 bg-white p-6 rounded-lg shadow-md">
                <div className="space-y-4">
                    <div>
                        <label htmlFor="start-url" className="block text-sm font-medium text-gray-700 mb-2">
                            起始 URL <span className="text-red-500">*</span>
                </label>
                    <input
                            id="start-url"
                        type="url"
                            value={startUrl}
                            onChange={(e) => setStartUrl(e.target.value)}
                            placeholder="https://example.com"
                            required
                            className="w-full border border-gray-300 rounded-md p-3 focus:ring-blue-500 focus:border-blue-500 outline-none"
                        />
                    </div>

                    <div>
                        <label htmlFor="depth" className="block text-sm font-medium text-gray-700 mb-2">
                            爬取层数 <span className="text-red-500">*</span> (1-10)
                        </label>
                        <input
                            id="depth"
                            type="number"
                            min="1"
                            max="10"
                            value={depth}
                            onChange={(e) => setDepth(parseInt(e.target.value) || 1)}
                            required
                            className="w-full border border-gray-300 rounded-md p-3 focus:ring-blue-500 focus:border-blue-500 outline-none"
                        />
                    </div>

                    <div>
                        <label htmlFor="keyword" className="block text-sm font-medium text-gray-700 mb-2">
                            关键字过滤 <span className="text-red-500">*</span>
                        </label>
                        <input
                            id="keyword"
                            type="text"
                            value={keyword}
                            onChange={(e) => setKeyword(e.target.value)}
                            placeholder="例如: case, solution 或 case solution"
                        required
                            className="w-full border border-gray-300 rounded-md p-3 focus:ring-blue-500 focus:border-blue-500 outline-none"
                    />
                        <p className="mt-1 text-xs text-gray-500">
                            仅保留包含任意关键字的 URL。支持多个关键字，用逗号或空格分隔（例如：case, solution 或 case solution，则 https://casecenter.com 和 https://solutions.com 都满足条件）
                        </p>
                    </div>

                    {/* 反爬虫选项 */}
                    <div className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg border border-gray-200">
                        <label className="flex items-center gap-2 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={enableAntiCrawl}
                                onChange={(e) => setEnableAntiCrawl(e.target.checked)}
                                className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                            />
                            <span className="text-sm font-medium text-gray-700">
                                增强型爬虫
                            </span>
                        </label>
                        <span className="text-xs text-gray-500">
                            (随机延迟 + 动态请求头，降低被拦截风险但速度较慢)
                        </span>
                    </div>

                    <div className="flex gap-3">
                    <button
                        type="submit"
                        disabled={loading}
                            className={`flex-1 px-6 py-3 text-white font-semibold rounded-md transition duration-150 ${
                            loading 
                                ? 'bg-gray-400 cursor-not-allowed' 
                                : 'bg-blue-600 hover:bg-blue-700'
                        }`}
                    >
                        {loading ? '爬取中...' : '开始爬取'}
                    </button>
                        {loading && (
                            <button
                                type="button"
                                onClick={handleStopCrawl}
                                className="px-6 py-3 text-white font-semibold rounded-md transition duration-150 bg-red-600 hover:bg-red-700"
                            >
                                停止
                            </button>
                        )}
                    </div>
                </div>
            </form>

            {/* 结果/错误展示 */}
            {error && (
                <div className="w-full max-w-2xl p-4 mb-4 text-sm text-red-800 bg-red-100 rounded-lg border border-red-300">
                    <strong>错误:</strong> {error}
                </div>
            )}

            {result && (
                <div className="w-full max-w-7xl bg-white p-6 rounded-lg shadow-md border-l-4 border-green-500">
                    <h2 className="text-2xl font-semibold mb-4 text-green-700">
                        ✅ 爬取成功
                    </h2>
                    <p className="mb-4 text-lg">
                        <strong>总计找到 {result.totalUrls} 个符合条件的 URL</strong>
                    </p>

                    {/* 按层级显示 */}
                    {result.layers && result.layers.length > 0 && (
                        <div className="space-y-4 mb-6">
                            {result.layers.map((layer, index) => (
                                <div key={index} className="border border-gray-200 rounded-lg p-4">
                                    <h3 className="text-lg font-semibold mb-2 text-blue-600">
                                        第 {layer.layer} 层：找到 {layer.count} 个 URL
                                    </h3>
                                    <div className="max-h-60 overflow-y-auto">
                                        <ul className="list-disc list-inside space-y-1 text-sm">
                                            {layer.urls.map((url, urlIndex) => (
                                                <li key={urlIndex} className="break-all">
                                                    <a 
                                                        href={url} 
                                                        target="_blank" 
                                                        rel="noopener noreferrer" 
                                                        className="text-blue-500 hover:underline"
                                                    >
                                                        {url}
                                                    </a>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* 两列布局：URL列表和AI分析 */}
                    <div className="flex flex-col lg:flex-row gap-6 border-t pt-4">
                        {/* 左侧：所有 URL 列表 */}
                        <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
                                <h3 className="text-xl font-medium">所有 URL 列表（已排序）</h3>
                                <div className="flex items-center gap-4 flex-wrap">
                                    {/* 搜索栏 */}
                                    <div className="flex items-center gap-2">
                                        <input
                                            type="text"
                                            value={searchKeyword}
                                            onChange={(e) => setSearchKeyword(e.target.value)}
                                            placeholder="搜索 URL..."
                                            className="px-3 py-1.5 text-sm border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500 outline-none w-48"
                                        />
                                        {searchKeyword && (
                                            <button
                                                onClick={() => setSearchKeyword('')}
                                                className="text-gray-400 hover:text-gray-600 text-sm"
                                                title="清除搜索"
                                            >
                                                ✕
                                            </button>
                                        )}
                                    </div>
                                    <span className="text-sm text-gray-600">
                                        已选中: {selectedUrls.size} / {sortedUrls.length} 
                                        {searchKeyword && ` (显示: ${filteredUrls.length})`}
                                    </span>
                                    <label className="flex items-center gap-2 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={isAllSelected}
                                            ref={(input) => {
                                                if (input) input.indeterminate = isIndeterminate;
                                            }}
                                            onChange={(e) => handleSelectAll(e.target.checked)}
                                            className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                                        />
                                        <span className="text-sm font-medium text-gray-700">
                                            {isAllSelected ? '取消全选' : `全选当前显示 (${filteredUrls.length})`}
                                        </span>
                                    </label>
                                </div>
                            </div>
                            <div className="max-h-[600px] overflow-y-auto bg-gray-50 p-4 rounded-lg border border-gray-200 relative">
                                {filteredUrls.length === 0 ? (
                                    <div className="text-center py-8 text-gray-500">
                                        {searchKeyword ? (
                                            <>
                                                <p>没有找到匹配的 URL</p>
                                                <p className="text-sm mt-2">搜索关键字: &quot;{searchKeyword}&quot;</p>
                                            </>
                                        ) : (
                                            <p>暂无 URL</p>
                                        )}
                                    </div>
                                ) : (
                                    <ul className="space-y-2">
                                        {filteredUrls.map((url, index) => {
                                        const isSelected = selectedUrls.has(url);
                                        const isFlying = flyingUrl === url;
                                        return (
                                            <li 
                                                key={index} 
                                                className={`flex items-start gap-3 p-2 rounded hover:bg-gray-100 transition-all duration-200 ${
                                                    isSelected ? 'bg-blue-50' : ''
                                                } ${isFlying ? 'animate-fly-to-right' : ''}`}
                                            >
                                                <input
                                                    type="checkbox"
                                                    checked={isSelected}
                                                    onChange={() => handleToggleUrl(url)}
                                                    className="mt-1 w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-blue-500 shrink-0"
                                                />
                                                <a 
                                                    href={url} 
                                                    target="_blank" 
                                                    rel="noopener noreferrer" 
                                                    className={`text-sm break-all flex-1 ${
                                                        isSelected 
                                                            ? 'text-blue-600 font-medium' 
                                                            : 'text-blue-500'
                                                    } hover:underline`}
                                                >
                                                    {index + 1}. {url}
                                                </a>
                                            </li>
                                        );
                                    })}
                                    </ul>
                                )}
                            </div>
                            {selectedUrls.size > 0 && (
                                <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                                    <p className="text-sm text-blue-800">
                                        <strong>提示：</strong>已选中 {selectedUrls.size} 个 URL，可在右侧进行 AI 分析。
                                    </p>
                                </div>
                            )}
                        </div>

                        {/* 右侧：AI 分析区域 */}
                        <div className="flex-1 min-w-0 lg:sticky lg:top-4 lg:self-start">
                            <div className={`bg-purple-50 border-2 rounded-lg p-6 shadow-lg transition-all duration-300 ${
                                flyingUrl ? 'border-purple-500 shadow-purple-300 shadow-xl scale-105' : 'border-purple-200'
                            }`}>
                                <h3 className="text-xl font-medium mb-4 text-purple-700 flex items-center gap-2">
                                    <span>🤖</span>
                                    <span>AI 分析</span>
                                    {selectedUrls.size > 0 && (
                                        <span className="ml-auto text-sm font-normal bg-purple-600 text-white px-3 py-1 rounded-full">
                                            {selectedUrls.size} 个URL
                                        </span>
                                    )}
                                </h3>
                                
                                {selectedUrls.size === 0 ? (
                                    <div className="text-center py-12 text-gray-500">
                                        <div className="text-4xl mb-4">📋</div>
                                        <p className="text-sm">请在左侧选择 URL 后开始分析</p>
                                        <p className="text-xs mt-2 text-gray-400">选中的URL会飞到这里 ✈️</p>
                                    </div>
                                ) : (
                                    <div className="space-y-4">
                                <div>
                                    <label htmlFor="password" className="block text-sm font-medium text-gray-700 mb-2">
                                        密码验证 <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        id="password"
                                        type="password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        placeholder="请输入密码"
                                        className="w-full border border-gray-300 rounded-md p-3 focus:ring-blue-500 focus:border-blue-500 outline-none"
                                    />
                                    <p className="mt-1 text-xs text-gray-500">
                                        请输入密码以启用AI分析功能
                                    </p>
                                </div>

                                <div>
                                    <label htmlFor="api-key" className="block text-sm font-medium text-gray-700 mb-2">
                                        API Key <span className="text-red-500">*</span>
                                    </label>
                                    <input
                                        id="api-key"
                                        type="password"
                                        value={apiKey}
                                        onChange={(e) => setApiKey(e.target.value)}
                                        placeholder="请输入您的API Key"
                                        className="w-full border border-gray-300 rounded-md p-3 focus:ring-blue-500 focus:border-blue-500 outline-none"
                                    />
                                    <p className="mt-1 text-xs text-gray-500">
                                        使用阿里云DashScope API（Moonshot-Kimi-K2-Instruct模型）
                                    </p>
                                </div>

                                <div>
                                    <div className="flex items-center justify-between mb-2">
                                        <label htmlFor="prompt" className="block text-sm font-medium text-gray-700">
                                            提示词 <span className="text-red-500">*</span>
                                        </label>
                                        <div className="flex items-center gap-3">
                                            <label className="flex items-center gap-2 cursor-pointer">
                                                <input
                                                    type="radio"
                                                    name="analysis-mode"
                                                    value="solution"
                                                    checked={analysisMode === 'solution'}
                                                    onChange={() => handleAnalysisModeChange('solution')}
                                                    className="w-4 h-4 text-purple-600 border-gray-300 focus:ring-purple-500"
                                                />
                                                <span className="text-sm font-medium text-gray-700">解决方案分析</span>
                                            </label>
                                            <label className="flex items-center gap-2 cursor-pointer">
                                                <input
                                                    type="radio"
                                                    name="analysis-mode"
                                                    value="competitor"
                                                    checked={analysisMode === 'competitor'}
                                                    onChange={() => handleAnalysisModeChange('competitor')}
                                                    className="w-4 h-4 text-purple-600 border-gray-300 focus:ring-purple-500"
                                                />
                                                <span className="text-sm font-medium text-gray-700">竞品参数分析</span>
                                            </label>
                                        </div>
                                    </div>
                                    <textarea
                                        id="prompt"
                                        value={prompt}
                                        onChange={(e) => setPrompt(e.target.value)}
                                        placeholder="请输入AI分析的提示词"
                                        rows={8}
                                        className="w-full border border-gray-300 rounded-md p-3 focus:ring-blue-500 focus:border-blue-500 outline-none font-mono text-sm"
                                    />
                                    <p className="mt-1 text-xs text-gray-500">
                                        当前模式: {analysisMode === 'solution' ? '解决方案分析' : '竞品参数分析'} - 切换模式会自动更新提示词模板
                                    </p>
                                </div>

                                        <button
                                            onClick={handleAnalyze}
                                            disabled={analyzing || !password.trim()}
                                            className={`w-full px-6 py-3 text-white font-semibold rounded-md transition duration-150 ${
                                                analyzing || !password.trim()
                                                    ? 'bg-gray-400 cursor-not-allowed'
                                                    : 'bg-purple-600 hover:bg-purple-700'
                                            }`}
                                        >
                                            {analyzing ? '分析中...' : `开始 AI 分析 (${selectedUrls.size} 个URL)`}
                                        </button>
                                    </div>
                                )}

                                {/* AI分析错误提示 */}
                                {analyzeError && (
                                    <div className="mt-4 p-4 text-sm text-red-800 bg-red-100 rounded-lg border border-red-300">
                                        <strong>错误:</strong> {analyzeError}
                                    </div>
                                )}

                                {/* AI分析结果 */}
                                {analyzeResult && (
                                    <div className="mt-6 space-y-4">
                                        <div className="p-4 bg-white border border-purple-200 rounded-lg">
                                            <div className="flex items-center justify-between mb-2">
                                                <h4 className="text-lg font-semibold text-purple-700">
                                                    ✅ AI 分析结果
                                                </h4>
                                                <div className="flex gap-2 flex-wrap">
                                                    <button
                                                        onClick={() => handleDownloadResult('txt')}
                                                        className="px-3 py-1.5 text-xs font-medium text-white bg-gray-600 hover:bg-gray-700 rounded-md transition-colors"
                                                        title="下载AI分析结果为文本文件"
                                                    >
                                                        📄 AI结果 TXT
                                                    </button>
                                                    <button
                                                        onClick={() => handleDownloadResult('md')}
                                                        className="px-3 py-1.5 text-xs font-medium text-white bg-purple-600 hover:bg-purple-700 rounded-md transition-colors"
                                                        title="下载AI分析结果为Markdown文件"
                                                    >
                                                        📝 AI结果 MD
                                                    </button>
                                                    <button
                                                        onClick={handleDownloadTxtDocument}
                                                        className="px-3 py-1.5 text-xs font-medium text-white bg-green-600 hover:bg-green-700 rounded-md transition-colors"
                                                        title="下载清洗后的文本文档集合"
                                                    >
                                                        📋 下载清洗文本
                                                    </button>
                                                </div>
                                            </div>
                                            <p className="text-sm text-gray-600">
                                                已分析 {analyzeResult.urlCount} 个URL，生成文档长度: {analyzeResult.fullTxtLength} 字符
                                            </p>
                                        </div>

                                        <div className="border border-gray-200 rounded-lg p-4 bg-white">
                                            <h4 className="text-md font-semibold mb-3 text-gray-700">
                                                AI 总结分析
                                            </h4>
                                            <div className="prose max-w-none bg-gray-50 p-4 rounded border border-gray-200 max-h-96 overflow-y-auto">
                                                <pre className="whitespace-pre-wrap text-sm text-gray-800 font-sans">
                                                    {analyzeResult.analysis}
                    </pre>
                                            </div>
                                        </div>

                                        <div className="border border-gray-200 rounded-lg p-4 bg-white">
                                            <h4 className="text-md font-semibold mb-3 text-gray-700">
                                                已分析的URL列表
                                            </h4>
                                            <ul className="space-y-2 max-h-60 overflow-y-auto">
                                                {analyzeResult.urlTitles.map((item, index) => (
                                                    <li key={index} className="text-sm border-b border-gray-200 pb-2">
                                                        <div className="font-medium text-blue-600">{item.title}</div>
                                                        <div className="text-gray-500 break-all">{item.url}</div>
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}
