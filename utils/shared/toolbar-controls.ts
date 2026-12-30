import { placeBeforeAny } from './dom';

export interface ToolbarControl {
  wrapper: HTMLElement;
}

export interface ToolbarControls<Control extends ToolbarControl> {
  place: (toolbar: Element, create: () => Control, laterSelectors: readonly string[]) => Control;
  find: (toolbar: Element) => Control | undefined;
  remove: (toolbar: Element) => void;
}

export function createToolbarControls<Control extends ToolbarControl>(): ToolbarControls<Control> {
  const controls = new WeakMap<Element, Control>();
  return {
    place(toolbar, create, laterSelectors) {
      let control = controls.get(toolbar);
      if (!control) {
        control = create();
        controls.set(toolbar, control);
      }
      placeBeforeAny(toolbar, control.wrapper, laterSelectors);
      return control;
    },
    find: (toolbar) => controls.get(toolbar),
    remove(toolbar) {
      controls.get(toolbar)?.wrapper.remove();
      controls.delete(toolbar);
    },
  };
}
