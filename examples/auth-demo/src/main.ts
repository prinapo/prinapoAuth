import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { Quasar } from 'quasar'
import '@quasar/extras/material-icons/material-icons.css'
import 'quasar/dist/quasar.css'
import '@prinapo/auth-quasar/style.css'
import { createPrinapoAuth } from '@prinapo/auth-quasar'
import App from './App.vue'
import { createDemoAdapter } from './auth'

const app = createApp(App)
app.use(createPinia())
app.use(Quasar, { config: {} })
app.use(createPrinapoAuth({ adapter: createDemoAdapter(), locale: 'it' }))
app.mount('#app')
