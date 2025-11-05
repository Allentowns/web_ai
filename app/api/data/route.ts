import { NextResponse } from 'next/server';

// 模拟一些后端数据
const mockData = [
  { id: 1, title: '学习 Next.js', completed: false },
  { id: 2, title: '创建全栈 Demo', completed: true },
  { id: 3, title: '部署应用', completed: false },
];

// 处理 GET 请求
export async function GET() {
  console.log('API 被调用了：GET /api/data');
  // 使用 NextResponse 返回 JSON 响应
  return NextResponse.json(mockData, { status: 200 });
}