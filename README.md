# 一周菜谱 · Weekly Menu

一个在浏览器里管理个人菜谱、照片和每周三餐的工具。首次使用时从空菜谱库开始。点击「新建菜谱」保存一道菜，再点周历中的「安排」把它加入一餐。

[网站](https://milesm0713.github.io/Weekly-Menu/) · [源码](https://github.com/MilesM0713/Weekly-Menu) · [阶段记录](DEVELOPMENT.md)

## 本地运行

使用 Node.js 22 或 24，在项目根目录运行：

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。长期使用请固定浏览器、浏览器配置文件和网址。浏览器按来源（协议、域名及端口）隔离存储，本机开发地址和线上地址拥有各自的数据。

## 日常使用

- **每周计划**从周一开始。桌面显示七天三餐表，手机按日期分组。点击一餐可以连续选择多道菜，调整顺序、更换或移除菜品。复制上周时，已有安排需要确认覆盖。复制会跳过已删除菜谱，已完成的历史制作记录保留。
- **菜谱库**支持收藏、搜索、筛选、排序和自定义分类。食材或调料每行填一项，例如「豆腐｜200 克」。上传或拍照后，图片在本机压缩至最长边 1200 像素，以 WebP 优先的 Blob 格式保存。删除菜谱后仍可查看已有计划与制作历史。
- **制作记录与统计**支持手动记录、按实际日期补录、编辑和删除。勾选计划菜品时，按操作当天的本地日期记一次。相同计划项重复完成仅生成一条记录。取消勾选只撤销该计划项的记录。
- **系统设置**提供主题、存储用量估算、备份恢复、清空操作和版本信息。默认跟随系统主题。

## 备份与恢复

1. 在「系统设置」选择「导出全部数据」，保存生成的 JSON 文件。备份包含数据库版本、导出时间及所有表，封面照片使用 Base64 编码。
2. 在目标浏览器打开网站并选择「导入备份」。系统检查版本、主键、数据类型、分类、餐次、关联记录及照片。
3. 确认后在一个 IndexedDB 事务内替换全部数据。文件无效或写入失败时保留原有数据。
4. 跨设备迁移使用同一份备份。清除网站数据、删除浏览器配置文件或结束无痕会话可能丢失数据。备份内含个人照片，请保存在自己的设备上。

## 架构与目录

React + TypeScript + Vite 构建静态前端，Tailwind CSS 与主题变量负责响应式布局和外观，Lucide 提供图标。Dexie 封装 IndexedDB，React 通过实时查询订阅本地数据。所有路由使用 URL 哈希，页面资源、字体和照片处理均可由本站或本机提供。

```text
.github/workflows/deploy.yml    main 分支自动测试、构建与部署
public/images/                 随站点发布的原创横幅
src/
  main.tsx                     应用布局、路由、反馈和主题
  pages/                       每周计划、菜谱库、记录统计、设置
  components/                  无障碍对话框、照片展示
  db/                          数据表、索引、版本迁移
  hooks/                       本地数据订阅
  lib/actions.ts               餐单与制作记录事务
  lib/backup.ts                备份序列化、数据校验和事务恢复
  lib/date.ts                  本地日历、周边界与日期运算
  lib/image.ts                 本地图片压缩
  types.ts                     共享业务类型
  styles.css                   主题、桌面与移动端布局
tests/unit/                    日期、迁移、事务和备份测试
tests/browser/                 桌面与手机视口的浏览器验收
```

### 数据模型

| 表 | 用途与约束 |
| --- | --- |
| recipes | UUID、封面 Blob 和软删除标志。保留创建与更新时间 |
| mealPlans | 日期 + 餐次唯一，每餐内的有序菜品项各有 UUID |
| cookingRecords | 菜谱 ID、名称快照、实际日期、来源和可选计划项 ID。计划项 ID 唯一 |
| categories | UUID 与唯一分类名称，首次打开时创建八个默认分类 |
| settings | 固定 UUID 的主题偏好 |

日历日期以本地 YYYY-MM-DD 保存，创建和更新时间使用带时区的 ISO 时间戳。次数、最近制作时间和完成状态均从制作记录计算。页面更新使用版本化迁移，开发测试使用内存模拟数据库或隔离的浏览器上下文。

## 测试和生产构建

```sh
npm run typecheck
npm test
npm run build
npm run test:e2e
```

本地端到端测试默认使用已安装的 Google Chrome。CI 使用 Playwright 的 Chromium，并在工作流中安装相应浏览器。在本地设置环境变量 `CI=1` 也可切换到该模式，此时先运行 `npx playwright install chromium`。浏览器测试自动在 43179 端口启动当前 dist 的预览服务。修改源代码后先重新构建。

单元测试覆盖跨年与闰日、周复制冲突、并发重复完成、精准撤销、软删除、排序替换、迁移、备份往返和失败回滚。浏览器测试在电脑和 Pixel 7 视口执行真实上传、刷新、编辑、周历安排、完成、撤销、删除和恢复。

## GitHub Pages 部署

本项目使用 GitHub Actions 发布静态产物。仓库的 Settings → Pages → Build and deployment 中选择 **GitHub Actions**。向 main 推送代码，或在 Actions 中手动运行 **Deploy Weekly Menu to Pages**。

工作流通过 npm ci 安装锁定依赖，执行测试、类型检查、生产构建与浏览器验收，然后仅上传 dist。部署作业依赖构建作业，使用 github-pages 环境。Vite 的相对 base 支持仓库子路径，刷新 `/#/recipes` 等哈希页面可直接恢复视图。[GitHub Pages 自定义工作流文档](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## 后续维护

新增数据库字段或索引时，在 src/db 中追加版本和迁移，并补充旧数据升级测试。备份格式变化时保留对应导入转换。修改计划和制作记录关系时同步检查唯一索引、事务、软删除和恢复校验。依赖更新后提交 package-lock.json，重新运行全部验证。

Git 只管理源码、构建配置和固定界面素材。个人照片进入浏览器数据库，测试上传使用同一张公开横幅。默认备份文件名、备份目录、依赖和构建产物均已加入忽略列表。

