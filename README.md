# 花影桌宠

一个置顶的透明桌宠。花影、红蝶和樱扇会跟着鼠标和键盘动作。粉紫长发、狐耳和樱花折扇是樱扇的特征。花影保留红梅帽饰和中式盘扣，红蝶保留深色长发、蝶饰和水手领。

## 安装

从 [GitHub Releases](https://github.com/MadridWen/desktop-pet/releases/latest) 下载安装包。

| 系统 | 安装包 |
| --- | --- |
| Windows 10 / 11（x64） | `BlossomDeskPet-…-win-x64.exe` |
| macOS 13 及以上（Apple 芯片） | `BlossomDeskPet-…-mac-arm64.dmg` |
| macOS 13 及以上（Intel） | `BlossomDeskPet-…-mac-x64.dmg` |
| Linux（x86-64） | `BlossomDeskPet-…-linux-x86_64.AppImage` |

macOS 版使用临时签名。打开磁盘映像并将应用拖入「应用程序」。首次运行时可能需要在系统设置的「隐私与安全性」点按「仍要打开」。Windows 安装程序没有商业代码签名。

Linux 先为 AppImage 授予执行权限。没有 FUSE 时，可用 `--appimage-extract` 解包，再运行 `squashfs-root/AppRun`。

## 使用

1. 拖动角色移动桌宠。点击齿轮或系统托盘打开设置。托盘可显示、隐藏桌宠，以及切换鼠标穿透。
2. 在「桌宠外观 → 角色套装」切换花影、红蝶和樱扇。可调人物大小、另存造型，或用 `.blossom2d` 文件分享角色套装、名称和人物大小。键鼠外观支持 104 键和 87 键布局。
3. Windows 和 macOS 可在「输入联动」启用键鼠跟随。macOS 需要在系统设置的「隐私与安全性 → 输入监控」允许 Blossom Desk Pet，再返回设置重新检测。设置窗口播放示例打字、握鼠标、眨眼和捂眼。
4. 启用隐私输入后，检测到密码框时桌宠闭眼并用双手遮挡。已识别的密码键位始终隐藏。Windows 依赖原生密码框样式或应用提供的无障碍标记，macOS 依赖系统安全输入。自绘输入框是否可识别取决于应用提供的标记。
5. 启用联动时，30 秒无键鼠活动会打盹。全屏收起支持 Windows、macOS 和 Linux X11。隐藏、锁屏或休眠时暂停联动。可在「通用设置」开启开机自启动。

升级时会读取旧版的窗口设置、键盘布局、输入选项、已命名造型、角色套装和人物大小。角色与行为设置仍由 `vector-settings.json` 保存。新版本沿用旧版桌面、键盘和鼠标的样式及朝向，读取已保存的键鼠图片、校准和位置。其他旧版图片、自定义部件和像素校准仍留在原目录，可用 [v1.0.29](https://github.com/MadridWen/desktop-pet/releases/tag/v1.0.29) 读取。

## 分层立绘和 2D 网格绑定

Canvas 2D 将立绘的各层贴到三角网格上。花影和红蝶沿用原绘制素材，樱扇分为头部、后发、身体、袖子、手和折扇。后发随姿态摆动，眼睛区域可局部变形。上臂、前臂和手腕分别驱动网格，肘部附近的顶点按权重跟随两个骨段。关节计算固定上臂和前臂的长度。键帽位置直接取原版键盘布局的实测坐标。主鼠标键在角色的左侧，从桌对面看位于右侧。

Windows 使用 Raw Input，macOS 使用只读 Quartz 监听。物理键位仅用于本地瞬时动画。应用不读取最终输入文字、不记录按键历史、不发送网络请求。

## 开发

需要 Node.js 24、Python 3 和原生构建工具。Windows 使用 Visual Studio C++ Build Tools，macOS 使用 Xcode 命令行工具，Linux 需要 XCB 和 RandR 开发头文件。

```sh
npm ci
npm run check
npm run build:native
npm start
```

在有图形界面的环境运行 `npm exec -- electron test/settings.integration.cjs` 可核验角色切换、旧配置迁移和造型配置导入导出。运行 `npm exec -- electron test/desktop-integration.cjs` 可核验原生全屏收起与 Windows 密码框检测。

在对应系统上执行 `npm run package -- --win --x64`、`npm run package -- --mac` 或 `npm run package -- --linux --x64` 构建安装包。GitHub Actions 按平台构建和测试，并在 Releases 提供 SHA-256 校验清单。
