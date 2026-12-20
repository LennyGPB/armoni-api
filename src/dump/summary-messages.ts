/** Textes des résumés d'actions (repris de fluid-web, messages/*.json → dump.summary). */
export const SUMMARY_MESSAGES = {
  fr: {
    createTask: 'À faire : {title}',
    createNote: 'Note : {content}',
    logExpense: '{amount} dépensés · {label}',
    addShoppingItem: 'À acheter : {name}',
    addShoppingItemQuantity: 'À acheter : {name} ({quantity})',
    logReading: 'Lecture : {book}',
    logReadingPages:
      '{pages, plural, one {# page lue} other {# pages lues}} · {book}',
    logReadingPercent: '{book} lu à {percent} %',
    logWorkout: 'Séance : {activity}',
    logWorkoutDuration: 'Séance : {activity} · {duration} min',
    logMeal: 'Repas : {description}',
    checkHabit: 'Habitude faite : {habit}',
    saveTripIdea: 'Idée de voyage : {destination}',
    saveTripIdeaPeriod: 'Idée de voyage : {destination} ({period})',
    whenDate: '{date}',
    whenDateTime: '{date} à {time}',
    suggestIdentity: 'Profil · qui tu es : {value}',
    suggestAspiration: 'Profil · nouvelle aspiration : {value}',
    suggestInterest: "Profil · nouveau centre d'intérêt : {value}",
    suggestRhythm:
      "Profil · rythme : {value, select, early {lève-tôt} late {couche-tard} lt30 {moins de 30 min par jour} 30to60 {30 à 60 min par jour} gt60 {plus d'1 h par jour} other {{value}}}",
    logReadingAtPage: '{book} · page {page}',
    logReadingStarted: 'Commencé : {book}',
    logReadingFinished: 'Terminé : {book}',
    logReadingAbandoned: 'Abandonné : {book}',
    saveBookNoteQuote: 'Citation · {book} : « {content} »',
    saveBookNoteThought: 'Note · {book} : {content}',
    addBookToList:
      '{status, select, READING {Ajouter {book} à ta bibliothèque (en cours) ?} READ {Ajouter {book} à tes livres lus ?} other {Ajouter {book} à ta liste à lire ?}}',
    checkHabitNew: 'Nouvelle habitude, faite : {habit}',
    checkHabitChoose: 'Quelle habitude ? « {habit} »',
    createHabitDaily: '{name}, tous les jours',
    createHabitWeekly:
      '{name}, {count, plural, one {# fois} other {# fois}} par semaine',
    createHabitWeekdays: '{name}, le {days}',
    logWorkoutDistance:
      '{activity} : {distance} km{duration, plural, =0 {} other { en # min}}',
    logWorkoutSets: '{sets} × {reps} {exercise}',
    logWorkoutPlanned: 'Séance du programme faite : {activity}',
    updateSportGoal:
      'Nouvel objectif sportif : {value, select, fitness {être en forme} muscle {prendre du muscle} weightLoss {perdre du poids} endurance {endurance} flexibility {souplesse} other {{value}}}',
    updateSportEquipment:
      "Tu t'entraînes maintenant {value, select, gym {à la salle} dumbbells {avec des haltères} none {sans matériel} other {{value}}}",
    updateSportSessions: '{count} séances par semaine',
    logRefund: 'Remboursement : {amount} ({label})',
    addSavings: '{amount} mis de côté pour {goal}',
    updateFoodDiet:
      'Nouveau régime : {value, select, omnivore {omnivore} vegetarian {végétarien} vegan {végan} halal {halal} kosher {casher} noPork {sans porc} other {{value}}}',
    updateFoodAvoid: 'À éviter désormais : {value}',
    updateFoodDislike: "Tu n'aimes pas : {value}",
    saveRecipe:
      '{idea, select, true {Idée pour ce soir} other {Recette}} : {title} · {minutes} min',
    addBooking: 'Réservation : {title}',
    addBookingDate: 'Réservation : {title}, {date}',
    addTripMoment: 'Moment fort : {text}',
    logMood:
      '{mood, select, 1 {Humeur : très dure} 2 {Humeur : pas terrible} 3 {Humeur : moyenne} 4 {Humeur : bien} other {Humeur : super}}',
    addGratitude: 'Merci pour : {text}',
    logSleep:
      'Nuit : {bedTime} → {wakeTime}{quality, select, 1 {, mal dormi} 2 {, moyen} 3 {, bien dormi} other {}}',
    logSleepHours:
      'Nuit : {duration}{quality, select, 1 {, mal dormi} 2 {, moyen} 3 {, bien dormi} other {}}',
    logSleepOnly:
      '{quality, select, 1 {Nuit : mal dormi} 2 {Nuit : moyenne} other {Nuit : bien dormi}}',
    addPetCare:
      '{pet} : {kind, select, titled {{title}} vaccine {vaccin} vet {vétérinaire} deworm {vermifuge} flea {antipuces} grooming {toilettage} other {soin}}',
    addPetCareDone:
      '{pet}, fait : {kind, select, titled {{title}} vaccine {vaccin} vet {vétérinaire} deworm {vermifuge} flea {antipuces} grooming {toilettage} other {soin}}',
    logPetWeight: '{pet} : {weight} kg',
    saveCoupleWish:
      '{kind, select, gift {Idée cadeau} other {Envie à deux}} : {text}',
    saveCoupleWishDate: 'À deux : {text}, {date}',
    addImportantDate: 'À ne pas oublier : {title}, {date}',
  },
  en: {
    createTask: 'To do: {title}',
    createNote: 'Note: {content}',
    logExpense: '{amount} spent · {label}',
    addShoppingItem: 'To buy: {name}',
    addShoppingItemQuantity: 'To buy: {name} ({quantity})',
    logReading: 'Reading: {book}',
    logReadingPages:
      '{pages, plural, one {# page read} other {# pages read}} · {book}',
    logReadingPercent: '{book} at {percent}%',
    logWorkout: 'Workout: {activity}',
    logWorkoutDuration: 'Workout: {activity} · {duration} min',
    logMeal: 'Meal: {description}',
    checkHabit: 'Habit done: {habit}',
    saveTripIdea: 'Trip idea: {destination}',
    saveTripIdeaPeriod: 'Trip idea: {destination} ({period})',
    whenDate: '{date}',
    whenDateTime: '{date} at {time}',
    suggestIdentity: 'Profile · who you are: {value}',
    suggestAspiration: 'Profile · new aspiration: {value}',
    suggestInterest: 'Profile · new interest: {value}',
    suggestRhythm:
      'Profile · rhythm: {value, select, early {early riser} late {night owl} lt30 {under 30 min a day} 30to60 {30 to 60 min a day} gt60 {over 1 h a day} other {{value}}}',
    logReadingAtPage: '{book} · page {page}',
    logReadingStarted: 'Started: {book}',
    logReadingFinished: 'Finished: {book}',
    logReadingAbandoned: 'Abandoned: {book}',
    saveBookNoteQuote: 'Quote · {book}: “{content}”',
    saveBookNoteThought: 'Note · {book}: {content}',
    addBookToList:
      '{status, select, READING {Add {book} to your library (reading)?} READ {Add {book} to your books read?} other {Add {book} to your reading list?}}',
    checkHabitNew: 'New habit, done: {habit}',
    checkHabitChoose: 'Which habit? “{habit}”',
    createHabitDaily: '{name}, every day',
    createHabitWeekly:
      '{name}, {count, plural, one {# time} other {# times}} a week',
    createHabitWeekdays: '{name}, on {days}',
    logWorkoutDistance:
      '{activity}: {distance} km{duration, plural, =0 {} other { in # min}}',
    logWorkoutSets: '{sets} × {reps} {exercise}',
    logWorkoutPlanned: 'Program session done: {activity}',
    updateSportGoal:
      'New sport goal: {value, select, fitness {getting fit} muscle {building muscle} weightLoss {losing weight} endurance {endurance} flexibility {flexibility} other {{value}}}',
    updateSportEquipment:
      'You now train {value, select, gym {at the gym} dumbbells {with dumbbells} none {without equipment} other {{value}}}',
    updateSportSessions: '{count} sessions a week',
    logRefund: 'Refund: {amount} ({label})',
    addSavings: '{amount} put aside for {goal}',
    updateFoodDiet:
      'New diet: {value, select, omnivore {omnivore} vegetarian {vegetarian} vegan {vegan} halal {halal} kosher {kosher} noPork {no pork} other {{value}}}',
    updateFoodAvoid: 'To avoid from now on: {value}',
    updateFoodDislike: "You don't like: {value}",
    saveRecipe:
      '{idea, select, true {Idea for tonight} other {Recipe}}: {title} · {minutes} min',
    addBooking: 'Booking: {title}',
    addBookingDate: 'Booking: {title}, {date}',
    addTripMoment: 'Highlight: {text}',
    logMood:
      '{mood, select, 1 {Mood: very hard} 2 {Mood: low} 3 {Mood: so-so} 4 {Mood: good} other {Mood: great}}',
    addGratitude: 'Thankful for: {text}',
    logSleep:
      'Night: {bedTime} → {wakeTime}{quality, select, 1 {, slept badly} 2 {, average} 3 {, slept well} other {}}',
    logSleepHours:
      'Night: {duration}{quality, select, 1 {, slept badly} 2 {, average} 3 {, slept well} other {}}',
    logSleepOnly:
      '{quality, select, 1 {Night: slept badly} 2 {Night: average} other {Night: slept well}}',
    addPetCare:
      '{pet}: {kind, select, titled {{title}} vaccine {vaccine} vet {vet} deworm {deworming} flea {flea treatment} grooming {grooming} other {care}}',
    addPetCareDone:
      '{pet}, done: {kind, select, titled {{title}} vaccine {vaccine} vet {vet} deworm {deworming} flea {flea treatment} grooming {grooming} other {care}}',
    logPetWeight: '{pet}: {weight} kg',
    saveCoupleWish:
      '{kind, select, gift {Gift idea} other {To do together}}: {text}',
    saveCoupleWishDate: 'Together: {text}, {date}',
    addImportantDate: 'To remember: {title}, {date}',
  },
} as const;
