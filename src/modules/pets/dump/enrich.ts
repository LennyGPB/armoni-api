import type { ProposedAction } from '../../../dump/schemas.js';
import { prisma } from '../../../prisma/client.js';
import type { ModuleContext } from '../../types.js';

import { findPet } from '../care.js';

/** « Le chat », « Rocky » : retrouve l'animal déjà connu. */
export async function enrichPetsActions(
  ctx: ModuleContext,
  actions: ProposedAction[],
): Promise<ProposedAction[]> {
  if (
    !actions.some((a) => a.tool === 'addPetCare' || a.tool === 'logPetWeight')
  )
    return actions;
  const pets = await prisma.pet.findMany({
    where: { userId: ctx.userId },
    select: { id: true, name: true, species: true },
  });
  const unnamed = ctx.locale === 'fr' ? 'Mon animal' : 'My pet';
  const resolve = (args: { pet: string; species: string | null }) => {
    const pet = findPet(pets, args.pet === '?' ? null : args.pet, args.species);
    return pet
      ? { petId: pet.id, pet: pet.name }
      : { petId: null, pet: args.pet === '?' ? unnamed : args.pet };
  };
  return actions.map((action) => {
    if (action.tool === 'addPetCare')
      return { ...action, args: { ...action.args, ...resolve(action.args) } };
    if (action.tool === 'logPetWeight')
      return { ...action, args: { ...action.args, ...resolve(action.args) } };
    return action;
  });
}
