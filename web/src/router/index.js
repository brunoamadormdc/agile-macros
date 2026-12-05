import { createRouter, createWebHistory } from "vue-router";
import TodayPage from "../pages/TodayPage.vue";
import DayPage from "../pages/DayPage.vue";
import WeekPage from "../pages/WeekPage.vue";
import LoginPage from "../pages/LoginPage.vue";
import RegisterPage from "../pages/RegisterPage.vue";
import CalculatorPage from "../pages/CalculatorPage.vue";
import PlansPage from "../pages/PlansPage.vue";
import { useAuthStore } from "../stores/auth";
import { trackEvent } from "../services/analytics";

const routes = [
  { path: "/", redirect: "/today" },
  { path: "/login", component: LoginPage, meta: { guestOnly: true } },
  { path: "/register", component: RegisterPage, meta: { guestOnly: true } },
  { path: "/termos", component: () => import("../pages/TermsPage.vue"), meta: { public: true } },
  { path: "/privacidade", component: () => import("../pages/PrivacyPage.vue"), meta: { public: true } },
  { path: "/consent", component: () => import("../pages/ConsentPage.vue"), meta: { requiresAuth: true, public: true } },
  { path: "/today", component: TodayPage, meta: { requiresAuth: true } },
  {
    path: "/day/:date",
    component: DayPage,
    props: true,
    meta: { requiresAuth: true },
  },
  { path: "/week", component: WeekPage, meta: { requiresAuth: true } },
  {
    path: "/connect",
    component: () => import("../pages/ConnectPage.vue"),
    meta: { requiresAuth: true },
  },
  {
    path: "/connections",
    component: () => import("../pages/ConnectionsPage.vue"),
    meta: { requiresAuth: true },
  },
  {
    path: "/account",
    component: () => import("../pages/AccountPage.vue"),
    meta: { requiresAuth: true },
  },
  {
    path: "/assistant",
    component: () => import("../pages/AssistantPage.vue"),
    meta: { requiresAuth: true },
  },
  {
    path: "/calculator",
    component: CalculatorPage,
    meta: { requiresAuth: true },
  },
  { path: "/plans", component: PlansPage, meta: { requiresAuth: true } },
  {
    path: "/welcome",
    component: () => import("../pages/OnboardingPage.vue"),
    meta: { requiresAuth: true },
  },
  {
    path: "/admin",
    component: () => import("../pages/AdminPage.vue"),
    meta: { requiresAuth: true, requiresAdmin: true },
  },
  {
    path: "/forgot-password",
    component: () => import("../pages/ForgotPasswordPage.vue"),
    meta: { guestOnly: true },
  },
  {
    path: "/reset-password",
    component: () => import("../pages/ResetPasswordPage.vue"),
    meta: { guestOnly: true },
  },
  {
    path: "/success",
    component: () => import("../pages/SuccessPage.vue"),
    meta: { requiresAuth: true },
  },
  {
    path: "/cancel",
    component: () => import("../pages/CancelPage.vue"),
    meta: { requiresAuth: true },
  },
];

const router = createRouter({
  history: createWebHistory(),
  routes,
});

router.beforeEach(async (to) => {
  const authStore = useAuthStore();

  if (authStore.token && !authStore.user) {
    await authStore.fetchMe();
  }

  if (to.meta.requiresAuth && !authStore.isAuthenticated) {
    // Volta para onde a pessoa ia depois de entrar (ex.: tela de consentimento do conector).
    return to.fullPath === "/today"
      ? "/login"
      : { path: "/login", query: { redirect: to.fullPath } };
  }

  // Documentos novos ou conta antiga sem aceite: leva à tela de aceite antes de qualquer outra.
  if (authStore.isAuthenticated && authStore.user?.needsConsent && !to.meta.public) {
    return { path: "/consent", query: { redirect: to.fullPath } };
  }

  if (to.meta.requiresAdmin && !authStore.isAdmin) {
    return "/today";
  }

  if (to.meta.guestOnly && authStore.isAuthenticated) {
    return "/today";
  }

  return true;
});

router.afterEach((to) => {
  // Usa o padrão da rota (/day/:date) para não gerar um path por data.
  if (to.meta.requiresAdmin) return;
  trackEvent("page_view", { path: to.matched.at(-1)?.path || to.path });
});

export default router;
