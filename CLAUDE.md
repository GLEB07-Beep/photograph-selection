# CLAUDE.md - Photograph Selection 项目开发指引

## 项目简介
一款 Windows 桌面照片筛选软件，支持索尼 .ARW RAW 格式浏览、精选标记、删除标记与批量回收站操作。

## 标准文档路径

| 文档 | 路径 | 说明 |
|------|------|------|
| 开发需求 | `docs/requirements.md` | 完整功能需求定义 |
| 技术规范 | `docs/tech-specs.md` | 技术栈、架构设计、模块说明 |
| 设计规范 | `docs/design-specs.md` | 配色、布局、交互规范 |
| 执行步骤 | `docs/execution-plan.md` | 分阶段开发步骤 |
| 开发日志 | `dev-logs/YYYY-MM-DD.md` | 每日开发记录 |

## 工作说明

### 开发前
1. 阅读 `docs/requirements.md` 了解当前要实现的功能需求
2. 查看 `docs/tech-specs.md` 确认技术方案和架构约束
3. 参考 `docs/design-specs.md` 确保 UI 实现符合设计规范
4. 查看 `docs/execution-plan.md` 了解当前所处的开发阶段

### 开发中
- **技术栈**：Electron + React + TypeScript + Vite
- **RAW 解码**：使用 sharp 或 libraw 处理 .ARW 文件
- **EXIF 提取**：使用 exifr 库读取拍摄参数
- **状态管理**：使用 Zustand
- **文件命名约定**：精选 = `PICK_` 前缀，删除 = `REJECT_` 前缀
- **每次修改后**更新 `dev-logs/` 中当天的日志文件

### 开发后
- 验证修改不影响现有功能
- 更新开发日志记录完成事项

## 编码约定
- TypeScript 严格模式
- React 函数组件 + Hooks
- CSS 模块化，主色调 #E3F2FD 淡蓝色系
- 文件操作在主进程（Electron Main），UI 在渲染进程
- 通过 IPC 进行主进程与渲染进程通信
- 文件名使用 kebab-case
- 组件名使用 PascalCase

## 禁止事项
- 不要引入非必要的第三方 UI 库（保持简洁）
- 不要在后端做重量级图像处理（影响性能）
- 不要修改 docs/ 中的标准文档除非需求变更
