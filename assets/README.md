# assets/

运行时资源目录。**除本 README 与 `live2d/manifest.json` 外，全部不入库。**

```
assets/
├── README.md                  ← 本文件（入库）
├── live2d/
│   ├── manifest.json          ← 模型清单（入库）
│   └── <model-id>/            ← 模型本体（.gitignore）
└── runtime/                   ← Cubism 运行时（.gitignore）
```

## 为什么这些文件不能入库

- **模型**：角色形象归 MAGES./Nitroplus 或模型作者所有，只能本地自用
- **Cubism 运行时**（`live2dcubismcore.min.js` / Cubism 2 的 `live2d.min.js`）：
  Live2D 公司的专有文件，其许可条款禁止再分发

## 放置模型

1. 新建目录 `assets/live2d/<model-id>/`
2. 把模型文件整体放进去（`*.model3.json` + `*.moc3` + 贴图 + motion）
3. 在 `assets/live2d/manifest.json` 里登记：

```json
{
  "id": "kurisu",
  "name": "牧濑红莉栖",
  "dir": "kurisu",
  "entry": "kurisu.model3.json",
  "scale": 1.0
}
```

- `entry` 以 `.model3.json` 结尾 → 走 Cubism 4
- `entry` 以 `.model.json` 结尾 → 走 Cubism 2

## 放置运行时

```
assets/runtime/live2dcubismcore.min.js   ← Cubism 4 必需
assets/runtime/live2d.cubism2.min.js     ← Cubism 2 必需
```

官方下载地址（需接受 Live2D 的许可协议）：
<https://www.live2d.com/en/sdk/download/web/>

缺文件时应用不会白屏：界面会说明缺哪个文件、该放到哪里。
