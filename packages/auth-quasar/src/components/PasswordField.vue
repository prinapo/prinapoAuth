<script setup lang="ts">
import { QBtn, QInput } from 'quasar'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useAuthI18n } from '../i18n'
import { estimatePasswordStrength, passwordScoreLabelKey, type PasswordScore } from '../passwordStrength'

interface Props {
  modelValue: string
  label: string
  autocomplete?: string
  disable?: boolean
  showStrength?: boolean
  hint?: string
  rules?: Array<(value: string) => boolean | string>
  testId?: string
}

const props = withDefaults(defineProps<Props>(), {
  autocomplete: 'current-password',
  disable: false,
  showStrength: false,
  hint: '',
  rules: () => [],
  testId: '',
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  keyup: [event: KeyboardEvent]
}>()

const { t } = useAuthI18n()
const visible = ref(false)
const capsLock = ref(false)
const score = ref<PasswordScore | null>(null)
let timer: ReturnType<typeof setTimeout> | null = null

watch(
  () => props.modelValue,
  value => {
    if (!props.showStrength) return
    if (timer) clearTimeout(timer)
    if (!value) {
      score.value = null
      return
    }
    timer = setTimeout(async () => {
      try {
        score.value = (await estimatePasswordStrength(value)).score
      } catch {
        score.value = null
      }
    }, 180)
  },
)

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer)
})

function onKey(event: KeyboardEvent): void {
  capsLock.value = Boolean(event.getModifierState?.('CapsLock'))
  emit('keyup', event)
}

function onInput(value: unknown): void {
  emit('update:modelValue', String(value ?? ''))
}

const inputType = computed(() => (visible.value ? 'text' : 'password'))
const strengthBars = computed(() => (score.value === null ? 0 : Math.max(1, score.value)))
</script>

<template>
  <div class="prinapo-password-field">
    <q-input
      :model-value="modelValue"
      :label="label"
      :type="inputType"
      :autocomplete="autocomplete"
      :disable="disable"
      :rules="rules"
      :hint="hint || undefined"
      :data-testid="testId || undefined"
      outlined
      @update:model-value="onInput"
      @keyup="onKey"
      @keydown="onKey"
    >
      <template #append>
        <q-btn
          flat
          round
          dense
          tabindex="-1"
          :icon="visible ? 'visibility_off' : 'visibility'"
          :aria-label="t(visible ? 'login.hidePassword' : 'login.showPassword')"
          :aria-pressed="visible"
          :disabled="disable"
          @click="visible = !visible"
        />
      </template>
    </q-input>
    <div v-if="capsLock" class="prinapo-password-field__caps text-caption text-warning">
      {{ t('login.capsLock') }}
    </div>
    <div v-if="showStrength && score !== null" class="prinapo-password-strength" :data-score="score" role="status">
      <div class="prinapo-password-strength__bars" aria-hidden="true">
        <span
          v-for="index in 4"
          :key="index"
          class="prinapo-password-strength__bar"
          :class="{ 'is-active': index <= strengthBars }"
        />
      </div>
      <span class="text-caption">{{ t(passwordScoreLabelKey(score)) }}</span>
    </div>
  </div>
</template>

<style scoped>
.prinapo-password-field__caps {
  margin-top: -12px;
  margin-bottom: 8px;
}

.prinapo-password-strength {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: -10px;
  margin-bottom: 10px;
  color: #616161;
}

.prinapo-password-strength__bars {
  display: flex;
  flex: 1;
  gap: 4px;
}

.prinapo-password-strength__bar {
  height: 4px;
  flex: 1;
  border-radius: 2px;
  background: rgba(0, 0, 0, 0.12);
}

.prinapo-password-strength__bar.is-active {
  background: currentColor;
}

.prinapo-password-strength[data-score='0'],
.prinapo-password-strength[data-score='1'] {
  color: #c62828;
}

.prinapo-password-strength[data-score='2'] {
  color: #ef6c00;
}

.prinapo-password-strength[data-score='3'] {
  color: #2e7d32;
}

.prinapo-password-strength[data-score='4'] {
  color: #1b5e20;
}
</style>
