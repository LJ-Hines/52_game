/**
 * Feature switches for systems that are parked for now.
 *
 *   chips  The ♟ chip currency (chip shop, chip drops from rare hands and
 *          moments). Off = every chip readout and the chip shop are hidden;
 *          chips still accrue quietly so nothing is lost when it returns.
 *   consumables  Lucky Cut, Re-Cut, Speed Run, Wild Pip and Hot Streak.
 *          Off = no shelf in the Shop, no mention in the text, and they do
 *          nothing; charges already bought stay in the save, unused, until
 *          the next cash-out clears them as it always has.
 */
export const FEATURES = {
  chips: false,
  consumables: false,
};
