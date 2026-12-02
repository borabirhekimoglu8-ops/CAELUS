/* Exact C99 mirror used ONLY when GNAT Ada compiler is unavailable on host and prebuilt Ada archive is absent. */
#include <stdbool.h>
#include <stdint.h>

bool caelus_spark_verify_berth_ukc(
    int64_t vessel_loa_mm,
    int64_t vessel_beam_mm,
    int64_t vessel_draft_mm,
    int64_t squat_mm,
    int64_t wave_heave_mm,
    int64_t berth_max_loa,
    int64_t berth_max_beam,
    int64_t port_depth_mm,
    int64_t min_ukc_mm
) {
    int64_t effective_ukc = port_depth_mm - vessel_draft_mm - squat_mm - wave_heave_mm;
    return (vessel_loa_mm <= berth_max_loa)
        && (vessel_beam_mm <= berth_max_beam)
        && (effective_ukc >= min_ukc_mm);
}

bool caelus_spark_verify_colreg19(
    uint32_t visibility_mnm,
    uint32_t rec_speed_ckn,
    uint32_t safe_speed_ckn
) {
    if (visibility_mnm < 2000U) {
        return ((uint64_t)safe_speed_ckn * 100ULL) <= ((uint64_t)rec_speed_ckn * 85ULL);
    }
    return true;
}

bool caelus_spark_verify_imo(uint32_t imo_candidate) {
    if (imo_candidate < 1000000U || imo_candidate > 9999999U) {
        return false;
    }
    uint32_t d1 = (imo_candidate / 1000000U) % 10U;
    uint32_t d2 = (imo_candidate / 100000U) % 10U;
    uint32_t d3 = (imo_candidate / 10000U) % 10U;
    uint32_t d4 = (imo_candidate / 1000U) % 10U;
    uint32_t d5 = (imo_candidate / 100U) % 10U;
    uint32_t d6 = (imo_candidate / 10U) % 10U;
    uint32_t d7 = imo_candidate % 10U;
    uint32_t weighted = d1 * 7U + d2 * 6U + d3 * 5U + d4 * 4U + d5 * 3U + d6 * 2U;
    return (weighted % 10U) == d7;
}
