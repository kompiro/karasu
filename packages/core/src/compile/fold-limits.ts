/** From what size a canvas opens folded (#2728). */

/** A `database` canvas with more lines than this opens folded. */
export const MAX_OPEN_DATABASE_LINES = 60;
/** With fewer boundaries than this, the domains of the entities fold the tables. */
export const MIN_BOUNDARIES_TO_FOLD_BY = 4;
/** One card for the whole database says nothing. */
export const MIN_GROUPS = 2;
/** An entity view with this many foreign entities opens with their domains folded. */
export const MIN_FOLDED_FOREIGN_ENTITIES = 20;
