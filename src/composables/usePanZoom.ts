import { computed, onScopeDispose, ref } from 'vue';

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.25;
const WHEEL_ZOOM_FACTOR = 0.002;
const DRAG_THRESHOLD_PX = 3;
const noop = () => {};

export function usePanZoom() {
  const zoom = ref(MIN_ZOOM);
  const panX = ref(0);
  const panY = ref(0);
  const isPanning = ref(false);
  let hasDragged = false;
  let stopPanning = noop;

  const isTransformed = computed(
    () => zoom.value !== MIN_ZOOM || panX.value !== 0 || panY.value !== 0
  );
  const transformStyle = computed(
    () =>
      `translate3d(${panX.value}px, ${panY.value}px, 0px) scale(${zoom.value})`
  );

  function reset() {
    zoom.value = MIN_ZOOM;
    panX.value = 0;
    panY.value = 0;
  }

  function setZoom(value: number) {
    zoom.value = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, Number(value.toFixed(2)))
    );
    if (zoom.value === MIN_ZOOM) {
      panX.value = 0;
      panY.value = 0;
    }
  }

  const zoomIn = () => setZoom(zoom.value + ZOOM_STEP);
  const zoomOut = () => setZoom(zoom.value - ZOOM_STEP);

  function zoomByWheel(event: WheelEvent) {
    event.preventDefault();
    setZoom(zoom.value - event.deltaY * WHEEL_ZOOM_FACTOR);
  }

  function toggleZoom() {
    if (zoom.value === MIN_ZOOM) zoom.value = 2;
    else reset();
  }

  function handleZoomKey(event: KeyboardEvent) {
    if (event.key === '+' || event.key === '=') zoomIn();
    else if (event.key === '-') zoomOut();
    else if (event.key === '0') reset();
  }

  function startPan(event: PointerEvent) {
    if (event.button !== 0) return;
    stopPanning();
    isPanning.value = true;
    hasDragged = false;
    const startX = event.clientX;
    const startY = event.clientY;
    const startPanX = panX.value;
    const startPanY = panY.value;

    const onPointerMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      if (
        Math.abs(dx) > DRAG_THRESHOLD_PX ||
        Math.abs(dy) > DRAG_THRESHOLD_PX
      ) {
        hasDragged = true;
      }
      panX.value = startPanX + dx;
      panY.value = startPanY + dy;
    };

    const onPointerUp = () => {
      isPanning.value = false;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      stopPanning = noop;
    };

    stopPanning = onPointerUp;
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }

  function consumeDrag() {
    const dragged = hasDragged;
    hasDragged = false;
    return dragged;
  }

  onScopeDispose(() => stopPanning());

  return {
    zoom,
    isPanning,
    isTransformed,
    transformStyle,
    reset,
    zoomIn,
    zoomOut,
    zoomByWheel,
    toggleZoom,
    handleZoomKey,
    startPan,
    stopPan: () => stopPanning(),
    consumeDrag
  };
}
