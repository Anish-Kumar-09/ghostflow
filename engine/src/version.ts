/**
 * Engine_Semantics_Version (requirement 10.4).
 *
 * Any change that alters a computed value, a NOISE value, a Run_Result field or the
 * canonical serialization of a run increments this number in the same change. The
 * Reference_Run records it, and the Regression_Test compares it.
 */
export const ENGINE_SEMANTICS_VERSION = 1;
