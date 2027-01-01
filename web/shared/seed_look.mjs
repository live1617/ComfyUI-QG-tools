// QG_Seed 的两种外观：完整卡片（默认）与紧凑一行（数字 + 模式胶囊 + 骰子）。
// 纯数据与决策，不碰 DOM、不依赖 ComfyUI，方便直接单测。
//
// 外观存进节点 properties（qg_seed_look），只在「紧凑」时写入，切回「完整」
// 就删掉——默认外观不在存档里留痕，工作流的 widgets_values 与提交的 prompt
// 两种外观下完全相同。上一次在设置弹窗里挑的外观（settings_menu 的
// localStorage 作用域 seed_look）则是新建种子节点的默认。

export const SEED_LOOK_PROPERTY = "qg_seed_look";
export const SEED_LOOK_FULL = "full";
export const SEED_LOOK_COMPACT = "compact";
export const SEED_LOOKS = [SEED_LOOK_FULL, SEED_LOOK_COMPACT];
export const SEED_LOOK_SCOPE = "seed_look";

export function seedLook(node) {
  return node?.properties?.[SEED_LOOK_PROPERTY] === SEED_LOOK_COMPACT
    ? SEED_LOOK_COMPACT
    : SEED_LOOK_FULL;
}

// 传进来的值不认识时按「完整」处理，别把脏值写进 properties。
export function setSeedLook(node, look) {
  if (!node) return SEED_LOOK_FULL;
  node.properties ??= {};
  if (look === SEED_LOOK_COMPACT) node.properties[SEED_LOOK_PROPERTY] = SEED_LOOK_COMPACT;
  else delete node.properties[SEED_LOOK_PROPERTY];
  return seedLook(node);
}

// 紧凑行那枚模式胶囊点一下的循环：随机 → 固定 → +1 → −1 → 随机。
// 取值是 ComfyUI「生成后控制」的控件值。
const CONTROL_CYCLE = ["randomize", "fixed", "increment", "decrement"];

export function nextControl(control) {
  const index = CONTROL_CYCLE.indexOf(control);
  // 不认识的模式按「固定」接下一档：不凭空抽走用户框里的数字。
  if (index < 0) return "fixed";
  return CONTROL_CYCLE[(index + 1) % CONTROL_CYCLE.length];
}

// 胶囊上写什么、悬停说什么。t 是双语函数（默认只给英文，UI 传 zhPair）。
export function controlChip(control, t = (en) => en) {
  switch (control) {
    case "randomize":
      return {
        text: t("Random", "随机"),
        title: t("Rolls a new seed after each run. Tap for Fixed.",
          "每次运行后重新抽一个种子。点一下切到「固定」。"),
      };
    case "increment":
      return {
        text: "+1",
        title: t("Adds 1 after each run. Tap for -1.",
          "每次运行后加 1。点一下切到「−1」。"),
      };
    case "decrement":
      return {
        text: "−1",
        title: t("Takes 1 off after each run. Tap for Random.",
          "每次运行后减 1。点一下切到「随机」。"),
      };
    default:
      return {
        text: t("Fixed", "固定"),
        title: t("Keeps this seed for every run. Tap for +1.",
          "每次都跑这一个种子。点一下切到「+1」。"),
      };
  }
}
