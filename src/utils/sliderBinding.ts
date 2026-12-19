import { computed } from 'vue';

export function sliderBinding(
  getter: () => number,
  setter: (value: number) => void,
  decimals = 2
) {
  return computed({
    get: () => [getter()],
    set: (value: number[]) => {
      if (value[0] !== undefined) setter(Number(value[0].toFixed(decimals)));
    }
  });
}
