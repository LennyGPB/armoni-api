import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'isPublic';
/** Route accessible sans jeton (toutes les autres exigent d'être connecté). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
