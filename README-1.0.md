# 荧标 GlyLight 1.0.0

面向草甘膦反应液荧光照片的中文安卓科研工具。包名 `cn.glylight.lab`，最低 API 26，目标 API 35。可离线使用，无需账号。项目独立实现了论文中针对草甘膦的 G 通道定量方法。作者的原版 OPPs POC Analyzer 与本应用是两套独立软件。

先读 [中文操作手册](docs/中文操作手册.html)。这是可离线打开和编辑的单文件 HTML，浏览器按 A4、100% 缩放、无页边距、打印背景、关闭页眉页脚可导出 PDF。应用使用系统 WebView，请保持更新。默认相机使用系统相机应用，未提供内部手动曝光或白平衡调节，实验中可先用专业模式拍摄，再导入未经美化的原图。

## 方法依据和计算边界

Yeru Liu et al. [In situ biosynthetic-driven fluorescence sensor combined with a smartphone platform for portable detection of glyphosate](https://doi.org/10.1016/j.microc.2026.117118). Microchemical Journal 221 (2026) 117118. 参照 2.5、3.7 节和图 4。

- 论文演示使用图 4F 给出的系数。令 x = log₁₀(C / nM)，G = 305.47 − 53.48 x，R² = 0.9803，标定范围 30–80 000 nM。论文手机法检出限 18 nM 不用作本机定量下限。示例图为程序合成。演示记录与实验分开，不进入科研导出。
- 实验检测采用同一份反应液的三个等大区域，读取校正图像方向后的原图像素，对每个区域取 RGB 平均值，再对三个 G 均值等权平均。圆形和 4∶3 矩形均支持。每张照片只作为一次读数。禁用重叠选区、透明像素以及任一区 G=255 像素占比达到 1% 的读数。1% 属于本软件的质控提醒阈值。
- 至少三个不同正浓度档参与普通最小二乘拟合。先按同一浓度对独立测量求 G 均值，逐档等权，空白样、被排除的标准点和演示数据不参与。样本标准差 SD 的分母为 n−1，CV 为 100 × SD / |均值|。独立重复不足两次时 SD、CV 空缺，均值为零时 CV 空缺。同批同样品或同浓度下用同一原图充当重复会被拦截，重新编码的副本仍须人工识别。
- 实验曲线 G = a x + b 要求负斜率。仅在范围内以 C = 10^((G−b)/a) nM 反算，1 µM = 1000 nM。范围外或未标定时不输出浓度。每次保存生成独立曲线版本。匹配设备和光照依赖用户如实填写，无法自动检验原图拍摄条件。
- 论文介绍的通用 RGB 比值拟合、其他农药判别和食品是否合格的判定不在本版本范围内。软件显示反应液的估计浓度，未折算原样质量分数。须用本机、固定拍摄条件和标准液标定，再用独立质控样检验适用范围、偏差、重复性及基质影响。尚无真机、标准液或实样性能验证。

## 目录

| 位置 | 功能 |
|---|---|
| app/src/main/java/cn/glylight/lab | MainActivity 管理本地 WebView、相机、系统文件选择与分块导出。PhotoProvider 仅对单个临时拍照文件授权 |
| app/src/main/assets | index.html、ui.css、main.js 管理界面与录入流程。tools.js 提供图表、本机数据库和导出桥接 |
| app/src/main/assets/roi.js | 图像方向、交互选区与原图像素统计 |
| app/src/main/assets/science.js | 演示参数、统计、分组、拟合及逆算 |
| app/src/main/assets/report.js、stream.js | 生成四表 XLSX 与含原图的 ZIP |
| app/src/main/res | 启动图标及主题 |
| tests/samples | 六张合成练习图、说明和生成器 |
| tests | 计算、图像、界面、导出和归档核对工具 |
| scripts/build-apk.sh | 无需 Gradle 的离线打包脚本 |
| CONTRACT.md | 记录、选区、曲线的数据结构 |

## 安装与数据管理

把交付的 APK 传到手机，在文件管理器打开，按系统提示安装。系统不允许安装时请遵守设备管理策略。应用未声明联网、相机或整盘存储权限，拍摄和选取照片通过 Android 系统组件完成。

照片、标定参数和实验记录以 IndexedDB 存在应用私有目录。卸载、清空应用数据、存储异常都有可能造成数据丢失。及时从「记录 → 导出 → Excel 和原图压缩包」另存到可靠位置。ZIP 内含 GlyLight.xlsx 和 photos 文件夹，支持复查，暂无回导功能。照片可含定位等元数据，分享前请检查。空白工作簿为记录模板，不支持导入建曲线。

实验记录以记录 ID、照片 ID、曲线版本关联。坐标基于按 EXIF 方向转正后的图像，以左上角为原点。原图保留导入时字节。单张限制 32 MiB、2400 万像素、长边 8192 像素。大批次按样品批次分别存档，保存过程中应为临时包和最终文件留足空间。

## 从源码构建

本次实际交付使用下列脚本。macOS 需 JDK 17、Android SDK Platform 35 和 Build Tools 35.0.0，以及系统 bash、zip、openssl。安装好这些工具后构建无需联网，在解压后的 GlyLight 目录执行。

```bash
export JAVA_HOME="$(/usr/libexec/java_home -v 17)"
export ANDROID_HOME="$HOME/Library/Android/sdk"
bash scripts/build-apk.sh
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify --verbose --print-certs build/glylight/GlyLight-1.0.0.apk
```

结果在 `build/glylight/GlyLight-1.0.0.apk`。默认将生成的签名材料放在 `~/.android/glylight-signing/`，可用环境变量 GL_SIGNING_DIR 更换。请妥善保管，勿提交到代码库。源码包不含私钥、口令、SDK 和构建缓存。以后更新同一包需沿用签名并递增版本号，版本号需同步修改脚本与 app/build.gradle。若用新密钥重建，不能直接覆盖原签名应用，卸载前请先导出数据。

也可在 Android Studio 打开 GlyLight 目录，选择 JDK 17 与 Gradle 8.9，项目使用 Android Gradle Plugin 8.7.3。未附 Gradle wrapper，需配置本机 Gradle，首次同步需取得 Gradle 插件。调试签名与本次交付签名不同。此路径未作单独构建验证。

## 复测

需近期 Node.js、Python 3.10+、本机 Chrome 和以下 Python 依赖。测试使用临时浏览器配置及合成图片，无需读取手机个人相册。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r tests/requirements.txt
node --test tests/*.test.js
python tests/samples/fixtures.py --check
python tests/roi_browser.py
python tests/report_verify.py
python tests/flow.py
```

如果 Chrome 不在系统默认位置，可将 GL_CHROME 和 CHROME_PATH 都设为浏览器的可执行文件路径。要生成独立空白表格可执行 `node tests/report.test.js --template workbook.xlsx`。

照 [练习说明](tests/samples/README.md) 导入六张原图，在单独的练习批次只保存一个曲线版本。点「记录 → 导出」选中该批次，保存 Excel 和原图压缩包。把它拷到电脑后执行下列命令，路径改为自己的 ZIP 文件。

```bash
python tests/verify_practice.py /path/to/GlyLight-export.zip
```

验证数据是人为设计的图像。四张标准图应产生三个浓度档，得到 G = 300 − 50 x。S01 读出 3.1623 µM，S02 高于标定上限且两个浓度单元格均未填写。真实设备或不同反应体系不应以此曲线检测。

