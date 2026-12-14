import type { Prisma } from '../generated/prisma/client.js';
import type { ProfileField } from '../dump/schemas.js';

import {
  CHRONOTYPES,
  DAILY_TIMES,
  INTERESTS_COUNT,
  isKnownOption,
  MAX_STORED_ASPIRATIONS,
  readRhythm,
} from './options.js';

type Tx = Prisma.TransactionClient;

/** Applique une suggestion acceptée au profil (dans la transaction fournie). */
export async function applyProfileSuggestion(
  tx: Tx,
  userId: string,
  field: ProfileField,
  value: string,
): Promise<void> {
  const profile = await tx.userProfile.upsert({
    where: { userId },
    create: { userId },
    update: {},
    select: { aspirations: true, interests: true, rhythm: true },
  });

  switch (field) {
    case 'identity':
      await tx.userProfile.update({
        where: { userId },
        data: { identity: value },
      });
      return;
    case 'aspirations': {
      if (profile.aspirations.includes(value)) return;
      // On garde les plus récentes si la liste est pleine.
      const aspirations = [...profile.aspirations, value].slice(
        -MAX_STORED_ASPIRATIONS,
      );
      await tx.userProfile.update({ where: { userId }, data: { aspirations } });
      return;
    }
    case 'interests': {
      if (profile.interests.includes(value)) return;
      const interests = [...profile.interests, value].slice(
        -(INTERESTS_COUNT + 3),
      );
      await tx.userProfile.update({ where: { userId }, data: { interests } });
      return;
    }
    case 'chronotype':
    case 'dailyTime': {
      const rhythm = readRhythm(profile.rhythm);
      if (field === 'chronotype' && isKnownOption(CHRONOTYPES, value))
        rhythm.chronotype = value;
      else if (field === 'dailyTime' && isKnownOption(DAILY_TIMES, value))
        rhythm.dailyTime = value;
      else return;
      await tx.userProfile.update({ where: { userId }, data: { rhythm } });
      return;
    }
  }
}
