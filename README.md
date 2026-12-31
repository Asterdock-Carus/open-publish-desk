# 开放发布台 · Open Publish Desk

在自己的电脑上管理多个创作账号。选择一次视频和封面，填写标题、简介与话题，然后按账号预填、立即提交或预约提交。无需注册发布台账号。

[下载 Windows 版](https://github.com/Asterdock-Carus/open-publish-desk/releases/latest) · [自定义平台教程](docs/custom-platform.md) · [反馈问题](https://github.com/Asterdock-Carus/open-publish-desk/issues) · [MIT License](LICENSE)

![发布视频界面，含模拟文案](docs/preview.png)

## 第一次使用

**Windows 64 位**

1. 安装 Google Chrome 或 Microsoft Edge。在 Releases 下载名称以 `windows-x64.zip` 结尾的文件，完整解压到任意可写目录。此包内含 Node.js 与运行依赖。
2. 双击 `Open-Publish-Desk.cmd`。浏览器会打开 [本机发布台](http://127.0.0.1:17843/)。运行期间保留控制台窗口。
3. 打开「平台与账号」，在想使用的平台点击「登录」。每个账号会打开自己的专用浏览器窗口。请在官方页面登录并核对创作者身份。
4. 回到「发布视频」，勾选账号，选择视频和可选封面，先试「仅预填」。预填会把素材真实上传到对应平台，可能产生草稿。确认各平台显示、声明和权限后再使用自动提交。

**从源码运行**

需要 Node.js 22 或更高版本、npm、Chrome 或 Edge。源码可以在其他桌面系统上尝试运行，当前发行包面向 Windows x64。

```sh
git clone https://github.com/Asterdock-Carus/open-publish-desk.git
cd open-publish-desk
npm ci --ignore-scripts
npm start
```

访问 http://127.0.0.1:17843/ 。使用 Ctrl+C 停止服务。

## 平台与账号

同一平台可以重复添加。为个人和团队账号分别取名，每个账号有独立的浏览器配置。账号名称由本地用户维护，页面显示「后台已打开」只表示浏览器已打开该站点。发布前应核对实际登录身份。

| 内置平台 | 需要留意 |
| --- | --- |
| 小红书 | 标题上限按 20 字检查。可选 AI 合成声明，注意封面裁切 |
| 微信视频号 | 支持单独编辑短标题。检查分享卡片和主页封面 |
| 哔哩哔哩 | 至少一个标签。若需要分区或额外声明，请在后台完成 |
| 抖音 | 检查横竖封面、作品可见范围和内容声明 |
| 微博 | 选择封面、类型、内容声明，按后台名称填写频道和子频道 |
| 自定义 | 提供官方发布页和表单选择器。可识别 HTML 文件、标题和正文控件，提交按钮与回执由用户明确配置 |

添加更多平台时，选择「自定义平台」，输入名称和正式发布页，保存后登录。点击「识别表单」核对候选控件，再点击「检测」。[查看详细示例](docs/custom-platform.md)。

## 定时和结果

- 预约按浏览器本地时间换算并保存在本机。系统通常于目标时间前 10 分钟启动上传，到点尝试点击提交。请保持电脑唤醒、联网、服务运行和账号登录。上传、转码或平台审核会影响实际公开时间。
- 同一账号逐条执行，多个账号可并行。大视频请留足带宽。超过目标时间 5 分钟尚未提交的预约停止自动提交。未开始的任务可改期或停止。停止本机任务无法撤回已经送到平台的作品。
- 仅当页面返回可识别的成功提示，任务才会显示收到回执。中断或结果不明时，先在作品管理核对，避免重复发稿。程序重启后恢复排队中的任务，执行中断的任务需要人工检查。
- 去重范围为本机仍保有记录、相同文件、相同账号的自动提交。通过手机、其他软件或手工预填发布的内容不在去重范围内。
- 支持 MP4、M4V、MOV（上限 8 GB）与 JPEG、PNG（上限 5 MB）。各平台可能另有格式限制。请确认素材授权、内容声明、可见范围和平台使用规则。需要验证码或人工审核时，请在官方后台处理。

## 数据与配置

服务只监听本机 127.0.0.1。登录状态保存在专用浏览器目录，视频副本、文案、配置和记录保存在本地。发布时浏览器会访问你所选的网站。请勿将数据目录上传到 GitHub、共享盘或问题反馈区。

| 变量 | 默认值与用途 |
| --- | --- |
| `OPD_DATA` | Windows 为 `%LOCALAPPDATA%\OpenPublishDesk`，其他环境为 `$XDG_DATA_HOME/OpenPublishDesk` 或 `~/.local/share/OpenPublishDesk` |
| `OPD_PORT` | 17843。不同实例请分别设置端口与独立数据目录 |
| `OPD_BROWSER` | 默认先尝试 Chrome，再尝试 Edge。可指定 `chrome` 或 `msedge` |

删除本机任务会移除本地媒体副本及该记录的去重依据。删除账号会关闭该账号的专用浏览器并清除其本机登录配置。源视频与平台作品保持不变。

## 测试和贡献

```sh
npm test
npm run test:browser
```

第二项需要 Chrome 或设置了 `OPD_BROWSER=msedge` 的 Edge。测试使用模拟表单和临时配置，不会对真实账号投稿。Windows 打包可在干净检出目录下运行 `powershell -File scripts/windows.ps1`，输出位于 dist。

这是浏览器自动化工具，平台页面改动、账户权限和登录验证可能中断流程。v0.1.0 的回归测试覆盖本地队列、账号管理、模拟表单预填与提交。五家平台的全部真实发布路径尚未逐一验证。反馈时请提供系统、浏览器、平台名称、操作步骤和脱敏后的错误描述。

本项目按 MIT 许可发布。部分平台交互参考 [social-auto-upload](https://github.com/dreammis/social-auto-upload)，保留[原许可](docs/social-auto-upload-LICENSE.txt)。发行包内 Node.js 许可位于 runtime/LICENSE，Playwright 许可和第三方声明随依赖提供。
