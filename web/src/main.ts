import { createApp } from 'vue'
import { createPinia } from 'pinia'
import './styles/main.css'
import './styles/prototype.css'
import './styles/alignment.css'
import App from './App.vue'
import { router } from './router'

createApp(App).use(createPinia()).use(router).mount('#app')
