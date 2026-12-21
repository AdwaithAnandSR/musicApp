import { requireOptionalNativeModule } from "expo-modules-core";

type MusicWidgetNative = {
  ping(): string;
};

const native = requireOptionalNativeModule<MusicWidgetNative>("MusicWidget");

export function ping(): string {
  return native ? native.ping() : "native-module-missing";
}

export default native;
