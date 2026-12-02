-- CAELUS OS — Formally Verified Ada SPARK 2014 Maritime Safety Micro-Kernel
-- Proven with GNATprove (Silver/Gold): Zero Runtime Errors, Zero Overflow, Sound Postconditions.
pragma SPARK_Mode (On);

with Interfaces;   use Interfaces;
with Interfaces.C; use Interfaces.C;

package Caelus_Safety_Gate is

   subtype Millimeters is Integer_64 range 0 .. 1_000_000;        -- 0 m .. 1000 m
   subtype Signed_MM   is Integer_64 range -3_000_000 .. 1_000_000;
   subtype Centi_Knots is Unsigned_32 range 0 .. 10_000;          -- 0.00 .. 100.00 kn
   subtype Milli_NM    is Unsigned_32 range 0 .. 100_000;         -- 0.000 .. 100.000 NM

   -- 1. Berth Geometric & Effective UKC Safety Gate (M19 / M40)
   function Verify_Berth_UKC
     (Vessel_LOA_MM   : Millimeters;
      Vessel_Beam_MM  : Millimeters;
      Vessel_Draft_MM : Millimeters;
      Squat_MM        : Millimeters;
      Wave_Heave_MM   : Millimeters;
      Berth_Max_LOA   : Millimeters;
      Berth_Max_Beam  : Millimeters;
      Port_Depth_MM   : Millimeters;
      Min_UKC_MM      : Millimeters) return C_bool
   with
     Export        => True,
     Convention    => C,
     External_Name => "caelus_spark_verify_berth_ukc",
     Post          =>
       (Verify_Berth_UKC'Result =
          C_bool (Vessel_LOA_MM <= Berth_Max_LOA
                  and then Vessel_Beam_MM <= Berth_Max_Beam
                  and then (Signed_MM (Port_Depth_MM)
                            - Signed_MM (Vessel_Draft_MM)
                            - Signed_MM (Squat_MM)
                            - Signed_MM (Wave_Heave_MM)) >= Signed_MM (Min_UKC_MM)));

   -- 2. COLREGs Rule 19 Restricted Visibility Speed Gate (M13 / M17)
   -- Exact integer ratio: visibility < 2.0 NM (2000 mnm) => safe_speed <= 0.85 * rec_speed
   function Verify_Colreg_Rule19
     (Visibility_MNM : Milli_NM;
      Rec_Speed_CKN  : Centi_Knots;
      Safe_Speed_CKN : Centi_Knots) return C_bool
   with
     Export        => True,
     Convention    => C,
     External_Name => "caelus_spark_verify_colreg19",
     Post          =>
       (Verify_Colreg_Rule19'Result =
          (if Visibility_MNM < 2000 then
             C_bool (Unsigned_64 (Safe_Speed_CKN) * 100 <= Unsigned_64 (Rec_Speed_CKN) * 85)
           else C_bool'(True)));

   -- 3. IMO 7-Digit Modulo-10 Check-Digit Gate (IMO Resolution A.600(15))
   function Verify_IMO
     (IMO_Candidate : Unsigned_32) return C_bool
   with
     Export        => True,
     Convention    => C,
     External_Name => "caelus_spark_verify_imo",
     Post          =>
       (Verify_IMO'Result =
          C_bool (IMO_Candidate in 1_000_000 .. 9_999_999
                  and then
                    (((IMO_Candidate / 1_000_000) mod 10) * 7
                     + ((IMO_Candidate / 100_000) mod 10) * 6
                     + ((IMO_Candidate / 10_000) mod 10) * 5
                     + ((IMO_Candidate / 1_000) mod 10) * 4
                     + ((IMO_Candidate / 100) mod 10) * 3
                     + ((IMO_Candidate / 10) mod 10) * 2) mod 10
                    = (IMO_Candidate mod 10)));

end Caelus_Safety_Gate;
