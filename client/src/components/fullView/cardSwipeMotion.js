export const MAX_DRAG_ANGLE = 38;
export const UNDER_BASE_SCALE = 0.9;
export const UNDER_DRAG_MAX_SCALE = 0.96;
export const UNDER_BASE_SCRIM = 0.5;
export const UNDER_DRAG_MIN_SCRIM = 0.16;
export const PARALLAX_TRANSLATE_RATIO = 0.07;

export const getFrontCardMotion = (angle, cardHeight) => {
  "worklet";
  return {
    translateX: (angle / 57.2958) * cardHeight * 0.52,
    rotateZ: angle * 0.22,
  };
};

const mix = (from, to, progress) => {
  "worklet";
  return from + (to - from) * progress;
};

export const getUnderlayMotion = (angle, direction, viewportWidth) => {
  "worklet";
  const absAngle = Math.min(Math.abs(angle), 90);
  const maxTranslate = viewportWidth * PARALLAX_TRANSLATE_RATIO;
  const dragTranslate = maxTranslate * 0.25;
  let scale;
  let scrim;
  let translate;

  if (absAngle <= MAX_DRAG_ANGLE) {
    const progress = absAngle / MAX_DRAG_ANGLE;
    scale = mix(UNDER_BASE_SCALE, UNDER_DRAG_MAX_SCALE, progress);
    scrim = mix(UNDER_BASE_SCRIM, UNDER_DRAG_MIN_SCRIM, progress);
    translate = mix(maxTranslate, dragTranslate, progress);
  } else {
    const progress = (absAngle - MAX_DRAG_ANGLE) / (90 - MAX_DRAG_ANGLE);
    scale = mix(UNDER_DRAG_MAX_SCALE, 1, progress);
    scrim = mix(UNDER_DRAG_MIN_SCRIM, 0, progress);
    translate = mix(dragTranslate, 0, progress);
  }

  return {
    scale,
    scrim,
    translateX: translate * direction,
  };
};
