import { createI18n } from 'vue-i18n';

export type AppLocale = 'fr' | 'en' | 'ar';

const LOCALE_KEY = 'askme_locale';

export const localeOptions: Array<{ value: AppLocale; label: string; shortLabel: string; dir: 'ltr' | 'rtl' }> = [
  { value: 'fr', label: 'Français', shortLabel: 'FR', dir: 'ltr' },
  { value: 'en', label: 'English', shortLabel: 'EN', dir: 'ltr' },
  { value: 'ar', label: 'العربية', shortLabel: 'AR', dir: 'rtl' }
];

const messages = {
  fr: {
    app: {
      tagline: 'Interrogez vos données en langage naturel',
      liveWorkspace: 'Workspace actif',
      newSource: 'Nouvelle source',
      language: 'Langue',
      notAuthenticated: 'Non authentifié'
    },
    pages: {
      workspace: 'Espace de travail',
      datasources: 'Sources de données',
      datasets: 'Explorateur de données',
      semantic: 'Couche sémantique',
      dashboards: 'Tableau de bord',
      playground: 'Query playground'
    },
    theme: {
      label: 'Thème',
      dark: 'Mode sombre',
      darkSubtitle: 'Centre de commande sombre',
      light: 'Mode clair',
      lightSubtitle: 'Studio clair'
    },
    sidebar: {
      groupAsk: 'Interroger',
      groupData: 'Données',
      groupAdmin: 'Administration',
      monitoring: 'Supervision IA',
      users: 'Utilisateurs',
      llm: 'Modèles IA',
      copilotReady: 'Copilot prêt',
      semanticOnline: 'Analyse sémantique en ligne',
      workspace: 'Espace de travail',
      dataSources: 'Sources de données',
      datasetExplorer: 'Explorateur de données',
      semanticLayer: 'Couche sémantique',
      dashboards: 'Tableau de bord',
      playground: 'Playground',
      logout: 'Déconnexion'
    },
    workspace: {
      showHistory: 'Afficher l’historique',
      hideHistory: 'Masquer l’historique',
      conversationMemory: 'Mémoire conversationnelle',
      queryHistory: 'Historique des requêtes',
      sourceContext: 'Contexte source',
      sourceTitle: 'Sélectionner la source',
      dataSources: 'Sources de données',
      activeSource: 'Source active',
      providerTitle: 'Provider Text-to-SQL',
      availableSources: 'Sources disponibles',
      refreshSources: 'Rafraîchir les sources',
      manageSources: 'Gérer les connexions',
      noSources: 'Aucune source disponible. Créez une connexion depuis l’écran Sources de données.'
    },
    chat: {
      copilot: 'AskMe Copilot',
      workspaceActive: 'Workspace actif',
      welcomeTitle: 'Analysez vos données en langage naturel',
      welcomeCopy:
        'Posez une question, vérifiez la requête générée, puis transformez le résultat en analyse ou en tableau de bord.',
      user: 'Vous',
      thinking: 'Analyse du contexte sémantique…',
      selectDatasource: 'Sélectionnez une source',
      placeholder: 'Posez vos questions à vos données…',
      activePlaceholder: 'Analysez, comparez, visualisez…',
      attachFile: 'Attacher un fichier',
      openDatasource: 'Ouvrir le panneau des sources',
      clearQuestion: 'Effacer la question',
      sendQuestion: 'Envoyer la question',
      enter: 'Enter',
      send: 'envoyer',
      suggestionsLabel: 'Suggestions de prompts BI',
      // Source sans couche sémantique : rien n'est connu du métier, les exemples restent neutres.
      suggestions: [
        'Combien de lignes contient chaque table ?',
        'Quelles colonnes contient cette source ?',
        'Créer un tableau de bord',
        'Montre un aperçu des données'
      ]
    },
    history: {
      title: 'Historique des requêtes',
      refresh: 'Rafraîchir',
      sql: 'SQL',
      empty: 'Aucun historique pour le moment.'
    }
  },
  en: {
    app: {
      tagline: 'Ask your data in natural language',
      liveWorkspace: 'Live workspace',
      newSource: 'New source',
      language: 'Language',
      notAuthenticated: 'Not authenticated'
    },
    pages: {
      workspace: 'Workspace',
      datasources: 'Data source workflow',
      datasets: 'Dataset explorer',
      semantic: 'Semantic layer',
      dashboards: 'Dashboard builder',
      playground: 'Query playground'
    },
    theme: {
      label: 'Theme',
      dark: 'Dark mode',
      darkSubtitle: 'Cinematic command center',
      light: 'Light mode',
      lightSubtitle: 'Bright analytics studio'
    },
    sidebar: {
      groupAsk: 'Ask',
      groupData: 'Data',
      groupAdmin: 'Administration',
      monitoring: 'AI monitoring',
      users: 'Users',
      llm: 'AI models',
      copilotReady: 'Copilot ready',
      semanticOnline: 'Semantic analytics online',
      workspace: 'Workspace',
      dataSources: 'Data Sources',
      datasetExplorer: 'Dataset Explorer',
      semanticLayer: 'Semantic Layer',
      dashboards: 'Dashboards',
      playground: 'Playground',
      logout: 'Logout'
    },
    workspace: {
      showHistory: 'Show Query History',
      hideHistory: 'Hide Query History',
      conversationMemory: 'Conversation memory',
      queryHistory: 'Query History',
      sourceContext: 'Source context',
      sourceTitle: 'Select source',
      dataSources: 'Data Sources',
      activeSource: 'Active datasource',
      providerTitle: 'Text-to-SQL provider',
      availableSources: 'Available datasources',
      refreshSources: 'Refresh datasources',
      manageSources: 'Manage connections',
      noSources: 'No datasource available. Create a connection from the Data Sources workflow.'
    },
    chat: {
      copilot: 'AskMe Copilot',
      workspaceActive: 'Workspace active',
      welcomeTitle: 'Analyze your data in natural language',
      welcomeCopy:
        'Ask a question, review the generated query, then turn the result into an insight or dashboard.',
      user: 'You',
      thinking: 'Analyzing semantic context...',
      selectDatasource: 'Select a datasource',
      placeholder: 'Ask questions to your data...',
      activePlaceholder: 'Analyze, compare, visualize...',
      attachFile: 'Attach file',
      openDatasource: 'Open datasource panel',
      clearQuestion: 'Clear question',
      sendQuestion: 'Send question',
      enter: 'Enter',
      send: 'send',
      suggestionsLabel: 'Suggested BI prompts',
      suggestions: [
        'How many rows does each table hold?',
        'Which columns does this source contain?',
        'Create a dashboard',
        'Show a preview of the data'
      ]
    },
    history: {
      title: 'Query History',
      refresh: 'Refresh',
      sql: 'SQL',
      empty: 'No query history yet.'
    }
  },
  ar: {
    app: {
      tagline: 'اسأل بياناتك باللغة الطبيعية',
      liveWorkspace: 'مساحة العمل نشطة',
      newSource: 'مصدر جديد',
      language: 'اللغة',
      notAuthenticated: 'غير مسجل الدخول'
    },
    pages: {
      workspace: 'مساحة العمل',
      datasources: 'مسار مصادر البيانات',
      datasets: 'مستكشف البيانات',
      semantic: 'الطبقة الدلالية',
      dashboards: 'منشئ اللوحات',
      playground: 'ساحة الاستعلام'
    },
    theme: {
      label: 'المظهر',
      dark: 'الوضع الداكن',
      darkSubtitle: 'مركز تحكم سينمائي',
      light: 'الوضع الفاتح',
      lightSubtitle: 'استوديو تحليلات مضيء'
    },
    sidebar: {
      groupAsk: 'استعلام',
      groupData: 'البيانات',
      groupAdmin: 'الإدارة',
      monitoring: 'مراقبة الذكاء الاصطناعي',
      users: 'المستخدمون',
      llm: 'نماذج الذكاء الاصطناعي',
      copilotReady: 'المساعد جاهز',
      semanticOnline: 'التحليلات الدلالية متصلة',
      workspace: 'مساحة العمل',
      dataSources: 'مصادر البيانات',
      datasetExplorer: 'مستكشف البيانات',
      semanticLayer: 'الطبقة الدلالية',
      dashboards: 'اللوحات',
      playground: 'التجارب',
      logout: 'تسجيل الخروج'
    },
    workspace: {
      showHistory: 'إظهار سجل الاستعلامات',
      hideHistory: 'إخفاء سجل الاستعلامات',
      conversationMemory: 'ذاكرة المحادثة',
      queryHistory: 'سجل الاستعلامات',
      sourceContext: 'سياق المصدر',
      sourceTitle: 'اختيار مصدر البيانات',
      dataSources: 'مصادر البيانات',
      activeSource: 'مصدر البيانات النشط',
      providerTitle: 'مزود Text-to-SQL',
      availableSources: 'مصادر البيانات المتاحة',
      refreshSources: 'تحديث مصادر البيانات',
      manageSources: 'إدارة الاتصالات',
      noSources: 'لا توجد مصادر بيانات متاحة. أنشئ اتصالا من مسار مصادر البيانات.'
    },
    chat: {
      copilot: 'AskMe Copilot',
      workspaceActive: 'مساحة العمل نشطة',
      welcomeTitle: 'حلل بياناتك باللغة الطبيعية',
      welcomeCopy: 'اطرح سؤالا، راجع الاستعلام الناتج، ثم حول النتيجة إلى رؤية أو لوحة تحكم.',
      user: 'أنت',
      thinking: 'تحليل السياق الدلالي...',
      selectDatasource: 'اختر مصدر بيانات',
      placeholder: 'اطرح أسئلتك على بياناتك...',
      activePlaceholder: 'حلل، قارن، اعرض...',
      attachFile: 'إرفاق ملف',
      openDatasource: 'فتح لوحة مصادر البيانات',
      clearQuestion: 'مسح السؤال',
      sendQuestion: 'إرسال السؤال',
      enter: 'Enter',
      send: 'إرسال',
      suggestionsLabel: 'اقتراحات أسئلة BI',
      suggestions: ['اعرض المبيعات الشهرية', 'قارن 2023 و 2024', 'أنشئ لوحة موارد بشرية', 'أفضل العملاء حسب المنطقة']
    },
    history: {
      title: 'سجل الاستعلامات',
      refresh: 'تحديث',
      sql: 'SQL',
      empty: 'لا يوجد سجل استعلامات بعد.'
    }
  }
};

const getInitialLocale = (): AppLocale => {
  const saved = localStorage.getItem(LOCALE_KEY);
  if (saved === 'fr' || saved === 'en' || saved === 'ar') return saved;
  return 'fr';
};

export const syncLocaleDocument = (locale: AppLocale) => {
  const option = localeOptions.find((item) => item.value === locale) || localeOptions[0];
  document.documentElement.lang = locale;
  document.documentElement.dir = option.dir;
  document.documentElement.dataset.askmeLocale = locale;
};

export const i18n = createI18n({
  legacy: false,
  locale: getInitialLocale(),
  fallbackLocale: 'fr',
  messages
});

export const setLocale = (locale: AppLocale) => {
  i18n.global.locale.value = locale;
  localStorage.setItem(LOCALE_KEY, locale);
  syncLocaleDocument(locale);
};

syncLocaleDocument(i18n.global.locale.value as AppLocale);
