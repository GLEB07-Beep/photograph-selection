# 📷 照片筛选 - Photo Culling App

一款 Windows 桌面照片筛选软件，专注于索尼 RAW 格式（.ARW）的快速浏览与筛选。

## 功能

- ✅ 索尼 .ARW RAW 格式解码与预览
- ✅ 自定义文件夹选择，照片数量无限制
- ✅ **精选标记**：文件名添加 PICK_ 前缀
- ✅ **淘汰标记**：文件名添加 REJECT_ 前缀（可随时取消）
- ✅ **批量确认删除**：筛选完成后一键移至回收站
- ✅ **自定义快捷键**：支持 P/X 等快捷键个性化绑定
- ✅ **EXIF 参数显示**：ISO、光圈、快门、焦距、相机型号等
- ✅ 淡蓝色简洁 UI 设计

## 开发

```bash
# 安装依赖
npm install

# 启动开发模式
npm run dev

# 构建生产版本
npm run build
```

## 技术栈

- Electron + React + TypeScript
- Vite 构建
- sharp / exifr 处理 RAW 与元数据
- 淡蓝色主题 (#E3F2FD)

## 项目文档

- [开发需求](docs/requirements.md)
- [技术规范](docs/tech-specs.md)
- [设计规范](docs/design-specs.md)
- [执行步骤](docs/execution-plan.md)
- [开发日志](dev-logs/)
