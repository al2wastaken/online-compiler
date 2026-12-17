/** Seçili satır listenin görünen kısmında kalsın; liste dikey veya (kısa ve genişken) yatay kayabilir. */
export function keepVisible(list: HTMLElement | undefined, item: Element | null | undefined): void {
  if (!list || !(item instanceof HTMLElement)) return;
  const top = item.offsetTop;
  const bottom = top + item.offsetHeight;
  if (top < list.scrollTop) list.scrollTop = top - 6;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 6;
  const left = item.offsetLeft;
  const right = left + item.offsetWidth;
  if (left < list.scrollLeft) list.scrollLeft = left - 6;
  else if (right > list.scrollLeft + list.clientWidth) list.scrollLeft = right - list.clientWidth + 6;
}
