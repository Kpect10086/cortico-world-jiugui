import { describeTools, type WorldDefinition } from 'cortico/world.ts';
import { JIUGUI_DEFAULTS, type JiuguiConfigSection } from './config.ts';
import { JIUGUI_TOOL_DECLS, JiuguiWorld } from './world.ts';

export const JIUGUI: WorldDefinition<JiuguiConfigSection> = {
  id:'jiugui',label:'酒鬼女神的酒诡',defaults:()=>({...JIUGUI_DEFAULTS}),
  create:ctx=>new JiuguiWorld({cfg:ctx.cfg,timezone:ctx.timezone}),
  describe:{
    tools:describeTools(JIUGUI_TOOL_DECLS,{
      jiugui_state:'读取接手状态和当前文字局面。',
      jiugui_stop:'交还控制权，保留游戏窗口。',
      jiugui_act:'操作者选用手动模式时提交单步动作。',
    }),
    events:[
      {type:'jiugui.state',description:'单局模式仅记录局面。已核实的直播按轮次提供比分、梵诡、已查杯和转盘反馈。'},
      {type:'jiugui.view',description:'当前步的游戏窗口小图，仅存档。'},
      {type:'jiugui.input',description:'单步操作及本地回执，仅存档。'},
      {type:'jiugui.draw',description:'单杯详情和干净抽牌差异，仅作为酒与卡关系的待核线索。'},
      {type:'jiugui.session',description:'对已核实单场接手的开始和结束回执。'},
      {type:'jiugui.end',description:'接手结束与停止原因。'},
    ],
  },
};
