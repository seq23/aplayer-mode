// Her official coach avatars (4 Dec 2026): Cindy Mercer is her Drive headshot, the other five were
// made in the same style for this app. 512 px JPGs, sharp at 3x up to the 168 pt call portrait.
// Record<CoachPersonaId, …> makes TypeScript refuse a missing or misspelled persona id.
import type { ImageSourcePropType } from 'react-native';
import type { CoachPersonaId } from '@apm/policy';

export const COACH_PORTRAITS: Readonly<Record<CoachPersonaId, ImageSourcePropType>> = {
  cindy_mercer: require('../../../assets/coaches/cindy_mercer.jpg'),
  monique_grant: require('../../../assets/coaches/monique_grant.jpg'),
  darius_brooks: require('../../../assets/coaches/darius_brooks.jpg'),
  grant_whitaker: require('../../../assets/coaches/grant_whitaker.jpg'),
  mei_ling_chen: require('../../../assets/coaches/mei_ling_chen.jpg'),
  kenji_sato: require('../../../assets/coaches/kenji_sato.jpg'),
};
