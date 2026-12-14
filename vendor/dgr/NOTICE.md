# 游戏桥接来源

[Unnori/cortico-world-dgr](https://github.com/Unnori/cortico-world-dgr/tree/91574574c76ac7ea1b0b57af83917c54118985a9) © 2026 Unnori，遵循 [MIT](LICENSE)。MinHook © 2009–2017 Tsuda Kageyu，见 [LICENSE-MINHOOK.txt](LICENSE-MINHOOK.txt)。Hacker Disassembler Engine 64 C © 2008–2009 Vyacheslav Patkov。

- npm 包 cortico-world-dgr 0.1.1 的 SHA-256 为 6CBCF133C93F936E548ACFDEDD71BD6BB0FE6C714016D30E53E22D20534F1938。沿用其桥接服务器、协议、受管安装器、原生组件、宿主、规则求解库和运行时元数据。
- 版本 0.8.0-jiugui5 的托管层在上述提交的独立副本运行 adapt.py 生成。脚本保留差异，应用到原始源码一次即可。使用 .NET 8 编译 bridge/Dgr.Ue5Probe/Dgr.Ue5Probe.csproj 的 Release 版，Version 为 0.8.0，FileVersion 为 0.8.0.0，仅打包生成的 Dgr.Ue5Probe.dll。六文件校验见 files.json。
- 调整了玩家合法动作、等待决策时的状态同步、已开杯的详情、醉酒与转移标志、返回吧台选项、首手控件与房间的优先级及握手版本。闭源游戏另由用户通过 Steam 提供。未引入 Unnori 的插画、界面、表情或角色素材。

- 0.2.8 的 version.dll 在上述上游版本应用 cursor-policy.patch 后重新编译。使用原构建脚本的原生编译和链接阶段，保留原托管五个文件。只在本进程收到本场接手信号时忽略游戏发出的系统光标定位，手动游玩按原逻辑处理。
