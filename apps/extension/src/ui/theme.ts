import type { Theme } from '../settings';

/**
 * Keep the shadcn `.dark` class on el in line with a Theme setting, following the system
 * colour scheme for 'system'. Returns a setter for later setting changes.
 */
export function followTheme(el: HTMLElement, initial: Theme): (theme: Theme) => void {
  const media = matchMedia('(prefers-color-scheme: dark)');
  let theme = initial;
  const apply = () =>
    el.classList.toggle('dark', theme === 'dark' || (theme === 'system' && media.matches));
  media.addEventListener('change', apply);
  apply();
  return (next) => {
    theme = next;
    apply();
  };
}
