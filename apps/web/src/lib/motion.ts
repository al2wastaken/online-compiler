/**
 * Merkezi animasyon yardımcıları (motion.dev).
 *   - Ölçülü ve keskin (Linear / Raycast tarzı): hızlı spring ve ease-out (140–240 ms).
 *   - Yalnızca GPU-hızlandırmalı özellikler (transform, opacity); düzen akışını ve kod yazmayı geciktirmez.
 *   - prefers-reduced-motion: reduce etkinse tüm animasyonlar otomatik atlanır.
 *   - SSR / prerender güvenli: window yoksa hiçbir işlem yapmaz.
 */
import { animate, inView, stagger } from 'motion';

export const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;

export const SPRING_SNAPPY = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 36,
  mass: 0.8,
};

export const SPRING_DRAWER = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 36,
  mass: 0.9,
};

export function reducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Açılır menüler (Görünüm, Tema, Model, Panel sağ tık): hafif ölçek + kayma ile hızlı açılış. */
export function popMenu(node: HTMLElement, options: { y?: number; origin?: string } = {}) {
  if (reducedMotion()) return {};
  if (options.origin) node.style.transformOrigin = options.origin;
  const controls = animate(
    node,
    { opacity: [0, 1], scale: [0.96, 1], y: [options.y ?? -4, 0] },
    SPRING_SNAPPY,
  );
  return {
    destroy() {
      controls.stop();
    },
  };
}

/** Yandan kayan çekmece (AI Chat geçmişi). */
export function slideDrawer(node: HTMLElement, options: { from?: 'left' | 'right' } = {}) {
  if (reducedMotion()) return {};
  const offset = options.from === 'right' ? 24 : -24;
  const controls = animate(node, { opacity: [0, 1], x: [offset, 0] }, SPRING_DRAWER);
  return {
    destroy() {
      controls.stop();
    },
  };
}

/** Çekmece arka plan karartması. */
export function fadeBackdrop(node: HTMLElement) {
  if (reducedMotion()) return {};
  const controls = animate(node, { opacity: [0, 1] }, { duration: 0.16, ease: EASE_OUT });
  return {
    destroy() {
      controls.stop();
    },
  };
}

/** Bildirim şeridi ve düzenleme modu çubuğu. */
export function noticeMotion(node: HTMLElement) {
  if (reducedMotion()) return {};
  const controls = animate(node, { opacity: [0, 1], y: [-8, 0] }, SPRING_SNAPPY);
  return {
    destroy() {
      controls.stop();
    },
  };
}

/**
 * HTML <dialog> öğesi: showModal() ile her açıldığında (open özniteliği gelince) yumuşak spring girişi yapar.
 */
export function dialogMotion(node: HTMLDialogElement) {
  if (typeof window === 'undefined' || typeof MutationObserver === 'undefined') return {};
  let controls: { stop: () => void } | null = null;
  let wasOpen = node.open;

  const play = () => {
    if (reducedMotion()) return;
    controls?.stop();
    controls = animate(node, { opacity: [0, 1], scale: [0.96, 1], y: [8, 0] }, SPRING_SNAPPY);
  };

  if (wasOpen) play();

  const observer = new MutationObserver(() => {
    if (node.open && !wasOpen) play();
    wasOpen = node.open;
  });
  observer.observe(node, { attributes: true, attributeFilter: ['open'] });

  return {
    destroy() {
      observer.disconnect();
      controls?.stop();
    },
  };
}

/** Yeni eklenen mesaj balonu, öneri/bütçe kartı veya görünüm geçişi. */
export function enterItem(node: HTMLElement, options: { y?: number; scale?: number; duration?: number } = {}) {
  if (reducedMotion()) return {};
  const y = options.y ?? 8;
  const duration = options.duration ?? 0.18;
  const keyframes =
    options.scale !== undefined
      ? { opacity: [0, 1], y: [y, 0], scale: [options.scale, 1] }
      : { opacity: [0, 1], y: [y, 0] };
  const controls = animate(node, keyframes, { duration, ease: EASE_OUT });
  return {
    destroy() {
      controls.stop();
    },
  };
}

/** Karşılama ekranı gibi alanlarda çocuk elemanları hızlı stagger (30–40 ms) ile içeri alır. */
export function staggerChildren(
  node: HTMLElement,
  options: { selector?: string; y?: number; step?: number; duration?: number } = {},
) {
  if (reducedMotion()) return {};
  const targets = options.selector ? [...node.querySelectorAll<HTMLElement>(options.selector)] : ([...node.children] as HTMLElement[]);
  if (!targets.length) return {};
  const controls = animate(
    targets,
    { opacity: [0, 1], y: [options.y ?? 10, 0] },
    { duration: options.duration ?? 0.22, delay: stagger(options.step ?? 0.035), ease: EASE_OUT },
  );
  return {
    destroy() {
      controls.stop();
    },
  };
}

/**
 * Dil tanıtım sayfaları için tek seferlik görünüm içi (scroll) animasyonu.
 * Prerender HTML'de görünürlük bozulmaz; yalnızca ekranın altından girerken yumuşakça gelir.
 */
export function inViewReveal(node: HTMLElement, options: { y?: number; staggerSelector?: string } = {}) {
  if (reducedMotion()) return {};
  const stop = inView(
    node,
    () => {
      const y = options.y ?? 12;
      if (options.staggerSelector) {
        const children = [...node.querySelectorAll<HTMLElement>(options.staggerSelector)];
        if (children.length) {
          animate(children, { opacity: [0, 1], y: [y, 0] }, { duration: 0.24, delay: stagger(0.04), ease: EASE_OUT });
          return;
        }
      }
      animate(node, { opacity: [0, 1], y: [y, 0] }, { duration: 0.24, ease: EASE_OUT });
    },
    { amount: 0.15 },
  );
  return {
    destroy() {
      stop();
    },
  };
}

/** Panel sekmesi veya mobil sekme aktifleştiğinde (hidden false -> true değil, görünür olunca) hafif fade+slide. */
export function tabReveal(node: HTMLElement, active: boolean) {
  let prev = active;
  let controls: { stop: () => void } | null = null;
  return {
    update(next: boolean) {
      if (next && !prev && !reducedMotion()) {
        controls?.stop();
        controls = animate(node, { opacity: [0.68, 1], y: [4, 0] }, { duration: 0.15, ease: EASE_OUT });
      }
      prev = next;
    },
    destroy() {
      controls?.stop();
    },
  };
}
