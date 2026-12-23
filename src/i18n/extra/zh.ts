import type { ExtraWords } from '../extraLocales';

export const words: ExtraWords = {
  ftl: `
home-ask-title = 问问 CAELUS
home-ask-open-full = 完整视图
home-ask-lead = 回答有关港口、船舶、天气和航线的问题，并标明每个答案的来源。
home-ask-lead-route = 航线 { $from } → { $to } 会随问题一起发送。
home-ask-input-label = 你的问题
home-ask-placeholder = 例如：进入这个港口需要哪些文件？
home-ask-submit = 提问
home-ask-busy = 正在回答
home-ask-chips-label = 常用问题
home-ask-chip-straits = 这条航线经过哪些海峡？
home-ask-chip-entry = 进入 { $port } 需要什么？
home-ask-chip-weather = { $port } 附近海况如何？
home-ask-chip-entry-generic = 进入港口需要哪些文件？
home-ask-chip-weather-generic = 今天鹿特丹附近海况如何？
home-ask-chip-agents-generic = 新加坡有哪些船舶代理？
home-ask-failed = 暂时无法回答，请稍后再试。
home-ask-source = 来源：
home-ask-ungrounded = 未使用经核实的数据，基于一般知识
home-ask-from-app = CAELUS 自行计算
home-ask-why = 为什么是这个答案？
home-ask-why-body = 以下屏幕信息已随问题发送：{ $context }
caelus-sea-greeting = 我是 CAELUS。关于大海，尽管问我。
caelus-sea-listen = 收听
caelus-sea-voice-off = 关闭语音
caelus-sea-voice-on = 开启语音
caelus-sea-no-voice = 此设备没有该语言的语音。你可以阅读回答，聆听海声。
caelus-sea-voice-failed = 设备无法启动语音。
caelus-sea-listening = 我在听。
caelus-sea-mic = 语音提问
caelus-sea-mic-title = 浏览器可能使用自己的服务器将你的语音转成文字。
caelus-sea-mic-none = 此浏览器不支持语音提问，请打字输入。
caelus-sea-mic-failed = 我没听清。
caelus-sea-placeholder = 输入你的问题
caelus-sea-wave = 浪高 { $height } 米
caelus-sea-wave-unknown = 浪高未知
caelus-sea-wave-at = { $place } · 外海浪高 { $height } 米
caelus-sea-wave-unknown-at = { $place } · 浪高未知
caelus-sea-roughest = 当前最汹涌海域，{ $height } 米 · { $place }
caelus-sea-more = 向下滚动查看更多
`,
  dictionary: {
    nav: {
      passage: '航线规划',
      fleet_studio: '船队与 3D 工作室',
      agencies: '港口与主管机关',
      manifests: '舱单与商务',
      executive: '财务',
      worldmonitor: '海峡',
      market_watch: '市场观察',
      gbrain: '公司记忆与文件',
      assistant: 'CAELUS Core',
    },
    app: {
      heroTitle: '规划一条新航线并检查是否可行',
      heroSubtitle: '按名称或港口代码选择出发港和目的港。航线、海峡水深、当地代理和收入估算会为你算好。',
      originLabel: '出发港',
      destinationLabel: '目的港',
      selectOriginPlaceholder: '选择出发港…',
      selectDestinationPlaceholder: '选择目的港…',
      launchPassageBtn: '打开 3D 海图与模拟器',
      juryDemoBtn: '3 分钟简介',
    },
  },
};
