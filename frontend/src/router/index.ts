import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import SeedHandoverView from '@/views/SeedHandoverView.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/seed-handover', name: 'seed-handover', component: SeedHandoverView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
