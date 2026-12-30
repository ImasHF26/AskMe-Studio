<template>
  <div class="grid min-h-svh bg-background text-foreground lg:grid-cols-[minmax(0,1.1fr)_minmax(420px,1fr)]">
    <aside class="auth-aside relative hidden overflow-hidden bg-zinc-950 text-zinc-50 lg:flex lg:flex-col lg:justify-between lg:p-10">
      <!-- Décor : halos lumineux qui dérivent lentement et grille de points estompée vers les bords. -->
      <div class="pointer-events-none absolute inset-0" aria-hidden="true">
        <div class="aurora aurora-a" />
        <div class="aurora aurora-b" />
        <div class="aurora aurora-c" />
        <div class="dot-grid absolute inset-0" />
      </div>

      <img :src="brandLogo" alt="AskMe Studio" class="reveal relative h-9 w-auto self-start" />

      <div class="relative grid max-w-lg gap-8">
        <div class="grid gap-6">
          <h1 class="reveal text-4xl font-semibold tracking-tight text-balance" style="--d: 80ms">
            Interrogez vos données en
            <span class="shimmer">langage naturel</span>
          </h1>
          <ul class="grid gap-2.5 text-sm text-zinc-300">
            <li
              v-for="(feature, i) in features"
              :key="feature"
              class="reveal flex items-center gap-2.5"
              :style="{ '--d': `${200 + i * 70}ms` }"
            >
              <Check class="size-4 text-emerald-400" />
              {{ feature }}
            </li>
          </ul>
        </div>

        <!-- Aperçu animé du parcours : question tapée, SQL généré, graphique. -->
        <figure class="demo reveal grid gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-md" style="--d: 600ms" aria-hidden="true">
          <div class="flex items-center gap-2 text-xs text-zinc-400">
            <Sparkles class="size-3.5 text-emerald-400" />
            Exemple de question
          </div>
          <p class="min-h-6 text-sm font-medium text-zinc-100">
            {{ typed }}<span class="caret" :class="{ 'opacity-0': phase === 'chart' }" />
          </p>
          <code class="sql truncate rounded-md bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-emerald-300" :class="{ 'is-on': phase !== 'typing' }">
            {{ current.sql }}
          </code>
          <div class="flex h-20 items-end gap-2">
            <span
              v-for="(h, i) in current.bars"
              :key="`${step}-${i}`"
              class="bar flex-1 rounded-t-[4px]"
              :class="{ 'is-on': phase === 'chart' }"
              :style="{ height: `${h}%`, '--i': i }"
            />
          </div>
        </figure>
      </div>

      <p class="reveal relative text-sm text-zinc-400" style="--d: 750ms">De la donnée brute à la décision assistée par l'IA</p>
    </aside>

    <main class="relative isolate flex items-center justify-center overflow-hidden p-6 sm:p-10">
      <!-- Décor discret : halo de la couleur de marque et grille de points, sous le formulaire. -->
      <div class="pointer-events-none absolute inset-0 -z-10" aria-hidden="true">
        <div class="form-glow form-glow-a" />
        <div class="form-glow form-glow-b" />
        <div class="form-grid absolute inset-0" />
        <!-- Graphiques en filigrane, un par coin pour ne jamais passer sous le formulaire. -->
        <svg class="ghost ghost-line" viewBox="0 0 220 120" fill="none">
          <path d="M4 112H216M4 112V6" class="ghost-axis" />
          <path pathLength="1" class="ghost-draw" d="M10 96 L42 78 L72 86 L104 52 L136 60 L168 30 L210 18" />
          <path d="M10 96 L42 78 L72 86 L104 52 L136 60 L168 30 L210 18 L210 112 L10 112 Z" class="ghost-area" />
        </svg>
        <svg class="ghost ghost-donut" viewBox="0 0 120 120" fill="none">
          <circle cx="60" cy="60" r="44" class="ghost-ring" stroke-dasharray="150 277" />
          <circle cx="60" cy="60" r="44" class="ghost-ring ghost-ring-soft" stroke-dasharray="80 277" stroke-dashoffset="-158" />
          <circle cx="60" cy="60" r="44" class="ghost-ring ghost-ring-faint" stroke-dasharray="30 277" stroke-dashoffset="-245" />
        </svg>
        <svg class="ghost ghost-bars" viewBox="0 0 200 120" fill="none">
          <path d="M4 114H196" class="ghost-axis" />
          <rect v-for="(h, i) in [46, 72, 58, 96, 80, 104]" :key="i" :x="12 + i * 31" :y="112 - h" width="20" :height="h" rx="3" class="ghost-bar" :style="{ '--i': i }" />
        </svg>
        <svg class="ghost ghost-scatter" viewBox="0 0 180 120" fill="none">
          <path d="M4 114H176M4 114V6" class="ghost-axis" />
          <circle v-for="([x, y], i) in [[20, 92], [38, 80], [52, 88], [66, 64], [84, 70], [98, 50], [116, 56], [132, 34], [150, 40], [166, 22]]" :key="i" :cx="x" :cy="y" r="4" class="ghost-dot" />
        </svg>
      </div>
      <div class="reveal beam w-full max-w-md rounded-2xl p-px" style="--d: 120ms">
        <div class="space-y-6 rounded-[calc(1rem-1px)] bg-card p-8 shadow-xl shadow-black/5">
          <img :src="iconSrc" alt="AskMe Studio" class="size-10 lg:hidden" />
          <slot />
        </div>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { Check, Sparkles } from '@lucide/vue';
import brandLogo from '../../../assets/images/logo_charte_graphique_dark.png';

const iconSrc = '/assets/images/icon_charte_graphique_light.png';
const features = [
  'Analyse conversationnelle',
  'Couche sémantique métier',
  'Génération SQL assistée par IA',
  'Tableaux de bord interactifs',
  'Gouvernance des données'
];
// Illustration du parcours, sans chiffres : les barres ne prétendent mesurer rien.
const demos = [
  { q: "Chiffre d'affaires par région", sql: 'SELECT region, SUM(montant) FROM ventes GROUP BY region', bars: [62, 88, 45, 71, 54] },
  { q: 'Top 5 produits les plus vendus', sql: 'SELECT produit, SUM(quantite) … ORDER BY 2 DESC LIMIT 5', bars: [92, 76, 63, 51, 40] },
  { q: 'Évolution des ventes par mois', sql: "SELECT date_trunc('month', date), SUM(montant) …", bars: [38, 47, 44, 60, 69, 83] }
];

const step = ref(0);
const typed = ref('');
const phase = ref<'typing' | 'sql' | 'chart'>('typing');
const current = computed(() => demos[step.value]);
let timer: ReturnType<typeof setTimeout> | undefined;

const later = (fn: () => void, ms: number) => (timer = setTimeout(fn, ms));
const play = () => {
  const q = current.value.q;
  phase.value = 'typing';
  typed.value = '';
  const type = (n: number) => {
    typed.value = q.slice(0, n);
    if (n < q.length) return later(() => type(n + 1), 45);
    later(() => (phase.value = 'sql'), 350);
    later(() => {
      phase.value = 'chart';
      later(() => {
        step.value = (step.value + 1) % demos.length;
        play();
      }, 3200);
    }, 1100);
  };
  type(1);
};

onMounted(() => {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    typed.value = current.value.q;
    phase.value = 'chart';
    return;
  }
  play();
});
onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped>
.aurora {
  position: absolute;
  border-radius: 999px;
  filter: blur(80px);
  opacity: 0.45;
  animation: drift 18s ease-in-out infinite alternate;
}
.aurora-a { width: 28rem; height: 28rem; top: -8rem; left: -6rem; background: #10b981; }
.aurora-b { width: 24rem; height: 24rem; bottom: -6rem; right: -4rem; background: #06b6d4; animation-duration: 22s; animation-delay: -6s; }
.aurora-c { width: 18rem; height: 18rem; top: 40%; left: 45%; background: #14b8a6; opacity: 0.25; animation-duration: 26s; animation-delay: -12s; }
@keyframes drift {
  from { transform: translate(0, 0) scale(1); }
  to { transform: translate(4rem, 3rem) scale(1.15); }
}
.dot-grid {
  background-image: radial-gradient(rgb(255 255 255 / 0.12) 1px, transparent 1px);
  background-size: 22px 22px;
  mask-image: radial-gradient(ellipse at 40% 50%, black 30%, transparent 75%);
}

.reveal {
  animation: reveal 0.7s cubic-bezier(0.2, 0.7, 0.2, 1) both;
  animation-delay: var(--d, 0ms);
}
@keyframes reveal {
  from { opacity: 0; transform: translateY(12px); filter: blur(4px); }
  to { opacity: 1; transform: none; filter: none; }
}

.shimmer {
  background: linear-gradient(90deg, #34d399, #22d3ee, #a7f3d0, #34d399);
  background-size: 300% 100%;
  background-clip: text;
  -webkit-background-clip: text;
  color: transparent;
  animation: shimmer 8s linear infinite;
}
@keyframes shimmer {
  to { background-position: 300% 0; }
}

.caret {
  display: inline-block;
  width: 2px;
  height: 1em;
  margin-left: 2px;
  vertical-align: -0.15em;
  background: #34d399;
  animation: blink 1s steps(2) infinite;
}
@keyframes blink {
  50% { opacity: 0; }
}

.sql {
  opacity: 0;
  transform: translateY(4px);
  transition: opacity 0.4s, transform 0.4s;
}
.sql.is-on { opacity: 1; transform: none; }

.bar {
  background: linear-gradient(to top, #059669, #34d399);
  transform: scaleY(0.04);
  transform-origin: bottom;
  opacity: 0.5;
  transition: transform 0.6s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.6s;
  transition-delay: calc(var(--i) * 70ms);
}
.bar.is-on { transform: none; opacity: 1; }

.form-glow {
  position: absolute;
  border-radius: 999px;
  filter: blur(90px);
  background: var(--primary);
  opacity: 0.14;
  animation: drift 24s ease-in-out infinite alternate;
}
.form-glow-a { width: 26rem; height: 26rem; top: -10rem; right: -8rem; }
.form-glow-b { width: 20rem; height: 20rem; bottom: -8rem; left: -6rem; opacity: 0.1; animation-delay: -10s; }
.form-grid {
  background-image: radial-gradient(color-mix(in oklch, var(--foreground) 10%, transparent) 1px, transparent 1px);
  background-size: 22px 22px;
  mask-image: radial-gradient(ellipse at center, black 20%, transparent 70%);
}

.ghost {
  position: absolute;
  color: var(--primary);
  opacity: 0.22;
  animation: float 9s ease-in-out infinite alternate;
}
.ghost-line { top: 7%; left: 6%; width: 15rem; }
.ghost-donut { top: 9%; right: 8%; width: 8rem; animation-delay: -3s; }
.ghost-bars { bottom: 8%; right: 7%; width: 13rem; animation-delay: -5s; }
.ghost-scatter { bottom: 10%; left: 7%; width: 12rem; animation-delay: -7s; }
.ghost-axis { stroke: currentColor; stroke-width: 1.5; opacity: 0.5; }
.ghost-draw {
  stroke: currentColor;
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: draw 2.4s 0.4s cubic-bezier(0.4, 0, 0.2, 1) forwards;
}
.ghost-area { fill: currentColor; opacity: 0.15; }
.ghost-ring { stroke: currentColor; stroke-width: 14; transform: rotate(-90deg); transform-origin: center; }
.ghost-ring-soft { opacity: 0.55; }
.ghost-ring-faint { opacity: 0.3; }
.ghost-bar {
  fill: currentColor;
  transform-box: fill-box;
  transform-origin: bottom;
  animation: grow 0.9s cubic-bezier(0.2, 0.8, 0.2, 1) both;
  animation-delay: calc(0.3s + var(--i) * 90ms);
}
.ghost-dot { fill: currentColor; }
@keyframes float {
  from { transform: translateY(0); }
  to { transform: translateY(-10px); }
}
@keyframes draw {
  to { stroke-dashoffset: 0; }
}
@keyframes grow {
  from { transform: scaleY(0); }
}

/* Liseré lumineux qui fait le tour de la carte du formulaire. */
@property --beam-angle {
  syntax: '<angle>';
  initial-value: 0deg;
  inherits: false;
}
.beam {
  background:
    conic-gradient(from var(--beam-angle), transparent 0 70%, color-mix(in oklch, var(--primary) 80%, transparent) 85%, transparent 100%),
    var(--border);
  animation: beam 6s linear infinite, reveal 0.7s cubic-bezier(0.2, 0.7, 0.2, 1) both;
  animation-delay: 0s, var(--d, 0ms);
}
@keyframes beam {
  to { --beam-angle: 360deg; }
}

@media (prefers-reduced-motion: reduce) {
  .aurora, .reveal, .shimmer, .caret, .form-glow, .beam, .ghost, .ghost-bar { animation: none; }
  .ghost-draw { animation: none; stroke-dashoffset: 0; }
  .sql, .bar { transition: none; }
}
</style>
