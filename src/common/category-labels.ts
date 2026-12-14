/** Libellés des catégories de dépenses (repris de fluid-web : dump.categories). */
export const CATEGORY_LABELS: Record<'fr' | 'en', Record<string, string>> = {
  fr: {
    groceries: 'Courses',
    food: 'Restos et cafés',
    leisure: 'Sorties',
    transport: 'Transport',
    housing: 'Logement',
    subscriptions: 'Abonnements',
    shopping: 'Shopping',
    health: 'Santé',
    travel: 'Voyage',
    gifts: 'Cadeaux',
    other: 'Autre',
  },
  en: {
    groceries: 'Groceries',
    food: 'Restaurants & cafés',
    leisure: 'Outings',
    transport: 'Transport',
    housing: 'Housing',
    subscriptions: 'Subscriptions',
    shopping: 'Shopping',
    health: 'Health',
    travel: 'Travel',
    gifts: 'Gifts',
    other: 'Other',
  },
};
