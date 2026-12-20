/**
 * Libellés anglais (copie de fluid-web/messages/en.json) : le contexte envoyé à l'IA est rédigé
 * en anglais, stable et compact, quelle que soit la langue de l'utilisateur.
 */
export const EN_LABELS = {
  identity: {
    student: 'Student',
    employee: 'Employee',
    freelancer: 'Freelancer',
    entrepreneur: 'Entrepreneur',
    developer: 'Developer',
    trader: 'Trader',
    parent: 'Parent',
    manager: 'Manager',
    creative: 'Creative',
    careerChange: 'Changing careers',
    jobSeeker: 'Job seeker',
    athlete: 'Athlete',
    retired: 'Retired',
    teacher: 'Teacher',
    healthcare: 'Healthcare worker',
    craftsman: 'Craftsperson',
    civilServant: 'Civil servant',
    intern: 'Intern / apprentice',
    creator: 'Content creator',
  },
  aspirations: {
    disciplined: 'More disciplined',
    serene: 'Calmer',
    fit: 'Fit',
    cultured: 'More cultured',
    investor: 'Better investor',
    creative: 'More creative',
    organized: 'More organized',
    entrepreneur: 'Entrepreneur',
    focused: 'More focused',
    confident: 'More confident',
    balanced: 'More balanced',
    financiallyFree: 'Financially free',
    healthier: 'Healthier',
    sociable: 'More sociable',
    leader: 'A better leader',
    curious: 'More curious',
  },
  interests: {
    spirituality: 'Spirituality',
    finance: 'Finance',
    psychology: 'Psychology',
    business: 'Business',
    philosophy: 'Philosophy',
    health: 'Health',
    science: 'Science',
    history: 'History',
    tech: 'Tech',
    art: 'Art',
    fiction: 'Fiction',
    music: 'Music',
    sport: 'Sport',
    travel: 'Travel',
    cooking: 'Cooking',
    cinema: 'Movies',
    nature: 'Nature',
    gaming: 'Gaming',
    selfImprovement: 'Self-improvement',
    languages: 'Languages',
    design: 'Design',
    photography: 'Photography',
    crypto: 'Crypto',
    astronomy: 'Astronomy',
    fashion: 'Fashion',
    parenting: 'Parenting',
  },
  chronotype: {
    early: 'Early riser',
    late: 'Night owl',
  },
  dailyTime: {
    lt30: 'Under 30 min',
    '30to60': '30 to 60 min',
    gt60: 'Over 1 h',
  },
  tone: {
    COACH: {
      name: 'Coach',
      description: 'Blunt and motivating',
    },
    BUDDY: {
      name: 'Buddy',
      description: 'Relaxed and kind',
    },
    SAGE: {
      name: 'Sage',
      description: 'Calm and reflective',
    },
    ASSISTANT: {
      name: 'Assistant',
      description: 'Neutral and efficient',
    },
  },
  registry: {
    READING: {
      name: 'Reading',
      questions: {
        favoriteBooks: {
          short: 'favorite books',
          options: {},
        },
        format: {
          short: 'format',
          options: {
            paper: 'Paper',
            ereader: 'E-reader',
            audio: 'Audio',
          },
        },
        pace: {
          short: 'pace',
          options: {
            weekly: 'A book a week',
            monthly: 'A book a month',
            less: 'Less than that',
          },
        },
      },
    },
    FOOD: {
      name: 'Food',
      questions: {
        diet: {
          short: 'diet',
          options: {
            omnivore: 'Omnivore',
            vegetarian: 'Vegetarian',
            vegan: 'Vegan',
            halal: 'Halal',
            kosher: 'Kosher',
            noPork: 'No pork',
          },
        },
        avoid: {
          short: 'avoids',
          options: {},
        },
        goal: {
          short: 'goal',
          options: {
            healthy: 'Eat healthy',
            bulk: 'Bulk up',
            weightLoss: 'Lose weight',
            cheapFast: 'Quick and cheap',
            pleasure: 'Enjoy myself',
          },
        },
        cookingLevel: {
          short: 'cooking level',
          options: {
            beginner: 'Beginner',
            intermediate: 'Comfortable',
            advanced: 'Confident',
          },
        },
        maxTime: {
          short: 'max time',
          options: {
            lt15: 'Under 15 min',
            '15to30': '15 to 30 min',
            '30to60': '30 to 60 min',
            gt60: 'Over 1 h',
          },
        },
      },
    },
    TRAVEL: {
      name: 'Travel',
      questions: {
        style: {
          short: 'style',
          options: {
            adventure: 'Adventure',
            relax: 'Relaxing',
            culture: 'Culture',
            nature: 'Nature',
            city: 'City',
          },
        },
        budget: {
          short: 'budget',
          options: {
            lt500: 'Under 500',
            '500to1500': '500 to 1,500',
            '1500to3000': '1,500 to 3,000',
            gt3000: 'Over 3,000',
          },
        },
        frequency: {
          short: 'frequency',
          options: {
            rarely: 'Rarely',
            yearly: 'Once a year',
            fewPerYear: 'A few times a year',
            monthly: 'Almost every month',
          },
        },
      },
    },
    SPORT: {
      name: 'Sport',
      questions: {
        goal: {
          short: 'goal',
          options: {
            fitness: 'Stay fit',
            muscle: 'Build muscle',
            weightLoss: 'Lose weight',
            endurance: 'Endurance',
            flexibility: 'Flexibility',
          },
        },
        level: {
          short: 'level',
          options: {
            beginner: 'Beginner',
            intermediate: 'Intermediate',
            advanced: 'Advanced',
          },
        },
        equipment: {
          short: 'equipment',
          options: {
            none: 'None',
            dumbbells: 'Dumbbells',
            gym: 'Gym',
          },
        },
        sessionsPerWeek: {
          short: 'sessions per week',
          options: {},
        },
      },
    },
    ROUTINES: {
      name: 'Routines',
      questions: {},
    },
    BUDGET: {
      name: 'Budget',
      questions: {
        currency: {
          short: 'currency',
          options: {
            EUR: 'Euro (€)',
            USD: 'Dollar ($)',
            GBP: 'Pound (£)',
            CHF: 'Swiss franc',
            CAD: 'Canadian dollar',
          },
        },
        watch: {
          short: 'watching',
          options: {
            groceries: 'Groceries',
            outings: 'Going out',
            subscriptions: 'Subscriptions',
            transport: 'Transport',
            shopping: 'Shopping',
            other: 'Other',
          },
        },
        savingsGoal: {
          short: 'savings goal',
          options: {},
        },
      },
    },
    MENTAL: {
      name: 'Mental (mood, gratitude, breathing)',
      questions: {
        goal: {
          short: 'wants',
          options: {
            lessStress: 'Less stress',
            betterMood: 'A better mood',
            moreEnergy: 'More energy',
            stepBack: 'To step back',
          },
        },
      },
    },
    SLEEP: {
      name: 'Sleep',
      questions: {
        hours: { short: 'hours needed', options: {} },
        disturbs: {
          short: 'what disturbs it',
          options: {
            screens: 'Screens',
            coffee: 'Coffee',
            stress: 'Stress',
            lateMeal: 'Late dinners',
            alcohol: 'Alcohol',
          },
        },
      },
    },
    PETS: {
      name: 'Pets',
      questions: {
        species: {
          short: 'animal',
          options: {
            dog: 'Dog',
            cat: 'Cat',
            rabbit: 'Rabbit',
            bird: 'Bird',
            fish: 'Fish',
            other: 'Other',
          },
        },
        petName: { short: 'name', options: {} },
      },
    },
    COUPLE: {
      name: 'Couple',
      questions: {
        partner: { short: 'partner', options: {} },
        likes: {
          short: 'they like',
          options: {
            restaurant: 'Restaurants',
            nature: 'Nature',
            culture: 'Culture',
            games: 'Games',
            cosy: 'Cosy evenings',
            sport: 'Moving',
          },
        },
        outingBudget: {
          short: 'outing budget',
          options: {
            free: 'Free',
            lt30: 'Under 30',
            '30to80': '30 to 80',
            gt80: 'Over 80',
          },
        },
      },
    },
  },
} as const;
