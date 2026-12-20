import type { InjectionKey, Ref } from 'vue';

export interface BtnToggleContext {
  isActive: (value: unknown) => boolean;
  select: (value: unknown) => void;
}
export const BTN_TOGGLE = Symbol('btn-toggle') as InjectionKey<BtnToggleContext>;

export interface TabsContext {
  active: Ref<unknown>;
  select: (value: unknown) => void;
}
export const TABS = Symbol('tabs') as InjectionKey<TabsContext>;
export const WINDOW = Symbol('window') as InjectionKey<Ref<unknown>>;
