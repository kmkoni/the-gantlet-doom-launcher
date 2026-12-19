<script setup lang="ts">
import { Gamepad2, Compass, Archive, Trophy, Crosshair, ScrollText, Settings2, Info } from "@lucide/vue";

export type View = "main" | "explore" | "idgames" | "cacowards" | "doomed-index" | "logs" | "settings" | "about" | "addCustom";

defineProps<{
  activeView: View;
}>();

const emit = defineEmits<{
  navigate: [view: View];
}>();

const topNav: { view: View; icon: typeof Gamepad2; label: string }[] = [
  { view: "main", icon: Gamepad2, label: "Play" },
  { view: "explore", icon: Compass, label: "Explore" },
  { view: "idgames", icon: Archive, label: "idgames" },
  { view: "cacowards", icon: Trophy, label: "Cacowards" },
  { view: "doomed-index", icon: Crosshair, label: "DOOMED Index" },
  { view: "logs", icon: ScrollText, label: "Logs" },
];

const bottomNav: { view: View; icon: typeof Settings2; label: string }[] = [
  { view: "settings", icon: Settings2, label: "Settings" },
  { view: "about", icon: Info, label: "About" },
];
</script>

<template>
  <nav aria-label="Main" class="doom-sidebar flex flex-col items-center py-4">
    <!-- Top Navigation -->
    <div class="flex flex-col gap-1 w-full px-2">
      <button
        v-for="item in topNav"
        :key="item.view"
        class="doom-nav-button relative flex w-full flex-col items-center justify-center py-2.5"
        :aria-current="activeView === item.view ? 'page' : undefined"
        @click="emit('navigate', item.view)"
      >
        <component :is="item.icon" :size="20" :stroke-width="activeView === item.view ? 2.5 : 2" aria-hidden="true" />
        <span class="mt-1" :class="item.view === 'cacowards' ? 'text-[9px] tracking-normal' : 'text-[10px]'">{{ item.label }}</span>
      </button>
    </div>

    <!-- Spacer -->
    <div class="flex-grow" />

    <!-- Bottom Navigation -->
    <div class="flex flex-col gap-1 w-full px-2">
      <button
        v-for="item in bottomNav"
        :key="item.view"
        class="doom-nav-button relative flex w-full flex-col items-center justify-center py-2.5"
        :aria-current="activeView === item.view ? 'page' : undefined"
        @click="emit('navigate', item.view)"
      >
        <component :is="item.icon" :size="20" :stroke-width="activeView === item.view ? 2.5 : 2" />
        <span class="text-[10px] mt-1">{{ item.label }}</span>
      </button>
    </div>
  </nav>
</template>
