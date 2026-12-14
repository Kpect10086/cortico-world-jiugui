import type { ConfigGroup } from 'cortico/core/types.ts';

export interface JiuguiConfigSection {
  enabled: boolean;
  allowControl: boolean;
  closeAfterMatch?:boolean;
  allowNewGame: boolean; allowNamedNewGame?: boolean; allowSceneImage: boolean;
  settleMs: number;
  maxSteps: number;
}
export const JIUGUI_DEFAULTS: JiuguiConfigSection = {
  enabled: false, allowControl: false, closeAfterMatch:true, allowNewGame: false, allowNamedNewGame: false, allowSceneImage: true, settleMs: 1250, maxSteps: 120,
};
export const JIUGUI_CONFIG_GROUP: ConfigGroup = {
  id: 'world:jiugui', owner: 'world:jiugui',
  schema: {
    type: 'object', title: '酒鬼女神的酒诡',
    description: '在 Steam 中文版使用。以短文本为主，找物品或识字不清时可附单张小图。先允许操作，再从接手面板选择持续游玩或指定局数。',
    properties: {
      'worlds.jiugui.allowControl': {type:'boolean',title:'允许操作游戏',description:'关闭立即撤销本次接手。开启后仍需手动交出游戏。', 'x-warning':true},
      'worlds.jiugui.closeAfterMatch': {type:'boolean',title:'整场结束后正常退出游戏',description:'仅自动接手且实际参与本局时生效。指定局数时等等级页稳定。下播或到期时仅请求关闭本场启动的游戏。手动收回、异常和只探索时保留游戏。'},
      'worlds.jiugui.allowNewGame': {type:'boolean',title:'面板接手时允许新游戏',description:'优先继续已有游戏。没有续玩时可从标题页或上场结束页新开一局。', 'x-warning':true},
      'worlds.jiugui.allowNamedNewGame': {type:'boolean',title:'点名开播时允许新游戏',description:'仅限主人明确要求开播玩本游戏且直播间已核实本场输出。无续玩时可从标题或上场结束页新开。到指定局数或本场时限后停止。', 'x-warning':true},
      'worlds.jiugui.allowSceneImage': {type:'boolean',title:'按需看场景',description:'识别不清时通常每四步至多一张小图，大转向、俯仰、交互后、受阻或转盘可即时更新。存入本机事件库，仅随当步发给当前模型。关闭后仅文字。'},
      'worlds.jiugui.settleMs': {type:'integer',title:'输入后等候',minimum:500,maximum:5000,'x-suffix':'ms'},
      'worlds.jiugui.maxSteps': {type:'integer',title:'每局决策上限',minimum:1,maximum:480,description:'包含等待和未执行的决策。达到上限或满 75 分钟交还控制，进入下一局时重新计算步数。'},
    }
  }
};
