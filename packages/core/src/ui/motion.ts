/**
 * 页面、浮层、底托统一只动画 transform 与 opacity。
 * 所有进出场函数在用户要求减弱动效时直接落位。单独使用 layoutId 的组件
 * 也应在该偏好开启时停用布局动画。
 */
import { useReducedMotion } from 'framer-motion';
import type { TargetAndTransition, Transition } from 'framer-motion';

/** 页面与检查器平滑减速，和 CSS 的 cc-pop / ease-spring 一致。 */
export const APPLE_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const PANEL_TRANSITION: Transition = { duration: 0.42, ease: APPLE_EASE };

/** 导航和分段底托采用接近临界阻尼的弹簧，连续切换时能平稳跟随。 */
export const PILL_SPRING: Transition = { type: 'spring', stiffness: 420, damping: 39, mass: 0.9 };

/** 保留已有菜单与弹窗的 200ms 缩放预设及其公开参数。 */
export const HOUSE_EASE: [number, number, number, number] = [0.22, 1.2, 0.36, 1];
export const SPRING: Transition = { duration: 0.2, ease: HOUSE_EASE };
export const POP_IN: Transition = SPRING;

/** 淡入 160ms / 淡出 150ms：遮罩、提示条这类轻量进出（都在 150-200ms 档内）。 */
export const FADE_IN: Transition = { duration: 0.16, ease: APPLE_EASE };
export const FADE_OUT: Transition = { duration: 0.15, ease: 'easeIn' };

/** toast 滑入（y: 8→0 + 淡入）200ms；滑出复用 FADE_OUT。 */
export const RISE: Transition = { duration: 0.2, ease: 'easeOut' };

/**
 * 把 useReducedMotion 的三态（true/false/null）归一成布尔。
 * null = 用户没有表达偏好 → 照常播放。
 */
export function useRespectReducedMotion(): boolean {
  return useReducedMotion() ?? false;
}

/** 一次进/出动画的三件套（spread 到 motion 组件上使用）。 */
export interface PresenceMotion {
  initial: TargetAndTransition | boolean;
  animate: TargetAndTransition;
  exit: TargetAndTransition;
}

/** reduced-motion 下的降级：不设初始偏移（initial=false 直接落位），进出零时长。 */
const NO_MOTION: PresenceMotion = { initial: false, animate: {}, exit: {} };

/** 视图切换只让新内容上移 6px，旧内容原地淡出，避免两层反向滑动。 */
export function viewMotion(reduced: boolean): PresenceMotion {
  if (reduced) return NO_MOTION;
  return {
    initial: { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0, transition: PANEL_TRANSITION },
    exit: { opacity: 0, transition: FADE_OUT },
  };
}

/**
 * 浮层弹出（TextViewer / OCR / 二维码 / 整理弹窗 / 右键菜单 / AI 助手页）：
 * scale 0.96→1 + 淡入 200ms house 曲线；退出反向 150ms。
 * 动机（统一）：浮层是「从无到有盖上来」的层级切换，进出都有动画才不会显得突兀。
 */
export function popMotion(reduced: boolean): PresenceMotion {
  if (reduced) return NO_MOTION;
  return {
    initial: { opacity: 0, scale: 0.96 },
    animate: { opacity: 1, scale: 1, transition: POP_IN },
    exit: { opacity: 0, scale: 0.96, transition: FADE_OUT },
  };
}

/** 遮罩淡入淡出：只动 opacity（scrim 本身没有形体，缩放没有意义）。 */
export function fadeMotion(reduced: boolean): PresenceMotion {
  if (reduced) return NO_MOTION;
  return {
    initial: { opacity: 0 },
    animate: { opacity: 1, transition: FADE_IN },
    exit: { opacity: 0, transition: FADE_OUT },
  };
}

/** 可为胶囊的位移指定弹簧，透明度仍按原时长淡入、淡出。 */
export function riseMotion(reduced: boolean, spring?: Transition): PresenceMotion {
  if (reduced) return NO_MOTION;
  const transition = (fade: Transition) => spring ? { y: spring, opacity: fade } : fade;
  return {
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0, transition: transition(RISE) },
    exit: { opacity: 0, y: 8, transition: transition(FADE_OUT) },
  };
}

/**
 * 挂载入场（空状态、搜索语法提示这类只进不出的元素）：fade + 上移 8px，150ms。
 * exit 留空：没有 AnimatePresence 时这个字段是惰性的，保留形状只为 spread 一致。
 */
export function enterMotion(reduced: boolean): PresenceMotion {
  if (reduced) return NO_MOTION;
  return {
    initial: { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0, transition: { duration: 0.15, ease: 'easeOut' } },
    exit: {},
  };
}
