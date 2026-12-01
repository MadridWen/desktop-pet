# 花影桌宠

一个置顶的透明桌宠。角色正坐在桌子中间，鼠标位于画面左侧，右侧的 QWERTY 键盘朝向角色。双手默认搭在键盘上，按键时指尖会移到对应的键帽，只点亮最近按下的那颗物理键。移动、点击或滚动鼠标时，角色的右手会移过去，停止操作后回到键盘。坐姿有轻微的呼吸起伏。默认角色会眨眼，瞳孔先看向键鼠，头部跟上，梅花旁的铜坠轻轻回摆。

![桌宠窗口截图，左图是双手打字，右图是角色用右手握鼠标](docs/desk-pet-preview.png)

在「设置 → 外观 → 角色套装」可以切换花影和红蝶。红蝶配有独立的长发图层、睁眼和闭眼头部、上半身及三种手势。两套角色分别保存换装图片，共用键盘和鼠标设置。

![红蝶桌宠窗口截图，从左到右为打字、握鼠标和眨眼](docs/red-butterfly-preview.png)

敲近处的键时，角色会收肘。够远键时，身体从腰部轻轻侧倾，带动肩膀和前臂。右手移向鼠标时会转腕，身体稍后跟上，停手后自然回正。[查看 4 秒动作演示](docs/arm-motion.gif)

## 安装

从 [GitHub Releases](https://github.com/MadridWen/desktop-pet/releases/latest) 下载对应的安装包。

| 系统 | 安装包 |
| --- | --- |
| Windows 10 / 11（x64） | `BlossomDeskPet-…-x64.exe` |
| macOS 13 及以上（Apple 芯片） | `BlossomDeskPet-…-arm64.dmg` |
| macOS 13 及以上（Intel 芯片） | `BlossomDeskPet-…-x64.dmg` |
| Linux（x86-64） | `BlossomDeskPet-…-linux-x86_64.AppImage` |

macOS 用户请打开磁盘映像并将应用拖入「应用程序」。安装包使用临时签名，未经 Apple 公证，首次打开时可能需要在系统设置的「隐私与安全性」中点按「仍要打开」。Windows 安装程序没有商业代码签名。

Linux 用户请给下载的 AppImage 授予执行权限，再运行该文件。如果系统无法挂载 AppImage，可运行 `./BlossomDeskPet-*-linux-x86_64.AppImage --appimage-extract`，再运行 `./squashfs-root/AppRun`。Linux 支持桌宠显示和外观设置。全局键鼠联动支持 Windows 和 macOS。

## 使用

1. 第一次打开会显示设置。Windows 和 macOS 用户可在「输入联动」中点击开启。macOS 还需要在「系统设置 → 隐私与安全性 → 输入监控」里启用 **Blossom Desk Pet**，返回应用后点「重新检测」。如果系统提示重新启动应用，请先退出桌宠再打开。请从 DMG 将应用拖进「应用程序」，再打开当前安装的版本并授权。
2. 拖动桌宠角色可以改变位置。点桌宠右上角的齿轮打开设置。在「桌面」里关闭「显示设置按钮」可隐藏齿轮。系统托盘或 macOS 菜单栏仍可打开设置、恢复齿轮、显示或隐藏桌宠以及停用输入联动。隐藏桌宠会暂停动画和输入联动。连续隐藏 30 秒后，应用释放桌宠窗口以节省内存。再次显示时恢复位置、尺寸和外观。
3. 在「外观」里选择 104 键全尺寸布局或 87 键无数字小键盘布局。点击键盘或鼠标行的「替换」可导入正俯视图片。两种布局各自保存键盘图片，按键和鼠标动画继续在对应位置显示。键盘图片请使用与所选布局相符的美式 ANSI 配列。
4. 角色的头部、上半身和手臂可以分别替换。所有图片支持单张 12 MB 以内的 PNG 或 JPEG，推荐使用透明 PNG。每行都可以复制对应的 AI 生图提示词。在睁眼原图上只编辑眼睛，保持画布尺寸和头部位置，再导入「闭眼头部」。应用提取眼部变化，让眼皮逐渐闭合、停顿，再张开。再次更换睁眼图后，可以为新头部导入配套的闭眼图。恢复默认头部会恢复默认眨眼。
5. 「桌宠大小」可从 10% 调到 150%，一起缩放桌宠窗口、桌面和设备。「人物大小」可从 10% 调到 120%，单独缩放头部、身体和手臂。缩小的人物会移向正在操作的键帽或鼠标。
6. 开启「鼠标穿透」后可以直接点击桌宠下方的窗口。要重新拖动桌宠，在托盘或菜单栏里关闭穿透即可。点击设置右上角的「退出应用」可以退出桌宠。

Windows 使用 Raw Input，macOS 使用只读 Quartz 事件监听。键盘输入按物理位置映射到所选布局，以本地瞬时状态驱动动画。应用不读取输入后的文字、不记录按键历史、不发送网络请求。设置和换装图片保存在本机，关闭联动、隐藏桌宠或锁屏时会停止监听。

## 开发

需要 Node.js 24、Python 3 和原生编译工具。Windows 使用 Visual Studio C++ Build Tools，macOS 使用 Xcode 命令行工具。

```sh
npm ci
npm run check
npm run build:native
npm start
```

在 Windows 运行 `npm run package -- --win --x64` 可生成 NSIS 安装程序。在目标架构的 Mac 运行 `npm run package -- --mac` 可生成 DMG。在 x64 Linux 上运行 `npm run package -- --linux --x64` 可生成 AppImage。发布工作流分别构建这四个安装包，并把安装包和 SHA-256 校验清单上传到同一个 GitHub Release。

默认角色的头部、上半身和双手由项目提供的参考图生成。

键盘的键区、键宽和外壳比例参考了 [FILCO Majestouch 2 官方配列图](https://www.diatec.co.jp/support/pdf/Majestouch2HAKUAdoc.pdf)。手腕和前臂的姿态参考了 [OSHA 键盘工位指南](https://www.osha.gov/etools/computer-workstations/components/keyboards)。
