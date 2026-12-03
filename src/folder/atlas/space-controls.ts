import { OrbitGizmo, type GizmoLabels } from '@semanticatlas/orbit-gizmo';
import '@semanticatlas/orbit-gizmo/style.css';
import { spaceOrientation, withSpaceOrientation, type SpaceDisplay, type SpaceElement } from '@semanticatlas/web';
import { h } from '../../app/dom';
import { t } from '../../i18n';

const choices = {
  projection: ['perspective', 'orthographic'],
  lighting: ['interior', 'exterior', 'zenith'],
  appearance: ['auto', 'dark', 'light'],
  orientation: ['cube', 'axes', 'sphere'],
} as const;

export function spaceControls(el: SpaceElement, folder: string) {
  const key = 'pwo.atlas.space.' + folder;
  let variant: 'cube' | 'axes' | 'sphere' = 'cube';
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (saved.display) el.setDisplay(saved.display);
    if (saved.environment) el.setEnvironment(saved.environment);
    if (choices.orientation.includes(saved.variant)) variant = saved.variant;
  } catch {
    /* Older settings can be replaced individually. */
  }
  const save = () => {
    try {
      localStorage.setItem(key, JSON.stringify({ display: el.getDisplay(), environment: el.getEnvironment(), variant }));
    } catch {
      /* optional */
    }
  };
  const host = h('div');
  let widget: OrbitGizmo;
  const labels = Object.fromEntries(
    (['navigation', 'help', 'home', 'rotateLeft', 'rotateRight', 'front', 'back', 'left', 'right', 'top', 'bottom'] as const).map(
      (k) => [k, t(`atlas.orbit.${k}`)]
    )
  ) as unknown as GizmoLabels;
  function mountWidget() {
    widget?.dispose();
    widget = new OrbitGizmo(host, {
      variant,
      labels,
      getOrientation: () => {
        const state = el.getViewState();
        return state ? spaceOrientation(state) : { yaw: 0, pitch: 0 };
      },
      setOrientation: (orientation, options) => {
        const state = el.getViewState();
        if (state) el.setViewState(withSpaceOrientation(state, orientation), options);
      },
      home: () => {
        el.fitAll();
        widget.refresh();
      },
    });
  }
  const controls = h('div', { class: 'atlas-controls' });
  for (const field of ['projection', 'lighting', 'appearance', 'orientation'] as const) {
    const select = h(
      'select',
      { 'aria-label': t(`atlas.space.${field}`) },
      ...choices[field].map((value) => h('option', { value }, t(`atlas.space.${value}`)))
    );
    select.value = field === 'orientation' ? variant : el.getDisplay()[field];
    select.onchange = () => {
      if (field === 'orientation') {
        variant = select.value as typeof variant;
        mountWidget();
      } else el.setDisplay({ ...el.getDisplay(), [field]: select.value } as SpaceDisplay);
      save();
    };
    controls.append(h('label', {}, t(`atlas.space.${field}`), ' ', select));
  }
  for (const field of ['grid', 'stars', 'shadows'] as const) {
    const box = h('input', {
      type: 'checkbox',
      checked: field === 'shadows' ? el.getDisplay().shadows !== false : el.getEnvironment()[field],
    });
    box.onchange = () => {
      if (field === 'shadows') el.setDisplay({ ...el.getDisplay(), shadows: box.checked });
      else el.setEnvironment({ ...el.getEnvironment(), [field]: box.checked });
      save();
    };
    controls.append(h('label', {}, box, ' ', t(`atlas.space.${field}`)));
  }
  const exposure = h('input', { type: 'range', min: 0.25, max: 2, step: 0.05, value: el.getDisplay().exposure });
  exposure.oninput = () => {
    el.setDisplay({ ...el.getDisplay(), exposure: Number(exposure.value) });
    save();
  };
  controls.append(h('label', {}, t('atlas.space.exposure'), exposure));
  mountWidget();
  const refresh = () => widget.refresh();
  el.addEventListener('sa-viewchange', refresh);
  return {
    element: h('div', {}, host, h('details', {}, h('summary', {}, t('atlas.space.settings')), controls)),
    refresh,
    dispose: () => {
      widget.dispose();
      el.removeEventListener('sa-viewchange', refresh);
    },
  };
}
