-- CAELUS OS — Formally Verified Ada SPARK 2014 Maritime Safety Micro-Kernel
-- Proven with GNATprove Level 2 (Z3 + CVC5 + Alt-Ergo): Zero Runtime Errors, Zero Overflow, Sound Pre/Post Contracts.
pragma SPARK_Mode (On);

with Interfaces;   use Interfaces;
with Interfaces.C; use Interfaces.C;

package Caelus_Safety_Gate is

   subtype Millimeters       is Integer_64  range 0 .. 1_000_000;          -- 0.000 m .. 1000.000 m
   subtype Signed_MM         is Integer_64  range -3_000_000 .. 1_000_000; -- signed clearance arithmetic
   subtype Centi_Knots       is Unsigned_32 range 0 .. 10_000;             -- 0.00 .. 100.00 kn
   subtype Wind_Centi_Knots  is Unsigned_32 range 0 .. 25_000;             -- 0.00 .. 250.00 kn
   subtype Milli_NM          is Unsigned_32 range 0 .. 100_000;            -- 0.000 .. 100.000 NM
   subtype Horizon_Seconds   is Unsigned_32 range 0 .. 86_400;             -- 0 .. 24h TCPA horizon (s)
   subtype Tenths_Hour_24h   is Unsigned_32 range 0 .. 240;                -- 0.0 .. 24.0 h in tenths
   subtype Tenths_Hour_7d    is Unsigned_32 range 0 .. 1_680;              -- 0.0 .. 168.0 h in tenths
   subtype Rest_Period_Count is Unsigned_32 range 0 .. 10;                 -- daily rest period splits
   subtype Risk_Flag         is Unsigned_32 range 0 .. 1;                  -- boolean 0/1 C-ABI flag
   subtype Minutes_Duration  is Unsigned_32 range 0 .. 43_200;             -- 0 .. 30 days AIS gap (min)
   subtype Wave_Millimeters  is Unsigned_32 range 0 .. 50_000;             -- 0.000 .. 50.000 m Hs

   -- 1. Berth Geometric & Effective UKC Safety Gate (Draft + Squat + Wave_Margin + Min_UKC <= Water_Depth)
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
     Pre           =>
       (Vessel_LOA_MM in 0 .. 1_000_000
        and then Vessel_Beam_MM in 0 .. 1_000_000
        and then Vessel_Draft_MM in 0 .. 1_000_000
        and then Squat_MM in 0 .. 1_000_000
        and then Wave_Heave_MM in 0 .. 1_000_000
        and then Berth_Max_LOA in 0 .. 1_000_000
        and then Berth_Max_Beam in 0 .. 1_000_000
        and then Port_Depth_MM in 0 .. 1_000_000
        and then Min_UKC_MM in 0 .. 1_000_000),
     Post          =>
       (Verify_Berth_UKC'Result =
          C_bool (Vessel_LOA_MM <= Berth_Max_LOA
                  and then Vessel_Beam_MM <= Berth_Max_Beam
                  and then (Signed_MM (Port_Depth_MM)
                            - Signed_MM (Vessel_Draft_MM)
                            - Signed_MM (Squat_MM)
                            - Signed_MM (Wave_Heave_MM)) >= Signed_MM (Min_UKC_MM)));

   -- 2a. COLREGs Rule 19 Full Restricted Visibility CPA / TCPA & Safe Speed Gate
   function Verify_Colreg_Rule19
     (Visibility_MNM   : Milli_NM;
      Rec_Speed_CKN    : Centi_Knots;
      Safe_Speed_CKN   : Centi_Knots;
      CPA_MNM          : Milli_NM;
      Min_CPA_MNM      : Milli_NM;
      TCPA_Seconds     : Horizon_Seconds;
      Min_TCPA_Seconds : Horizon_Seconds) return C_bool
   with
     Export        => True,
     Convention    => C,
     External_Name => "caelus_spark_verify_colreg_rule19",
     Pre           =>
       (Visibility_MNM <= 100_000
        and then Rec_Speed_CKN <= 10_000
        and then Safe_Speed_CKN <= 10_000
        and then CPA_MNM <= 100_000
        and then Min_CPA_MNM <= 100_000
        and then TCPA_Seconds <= 86_400
        and then Min_TCPA_Seconds <= 86_400),
     Post          =>
       (Verify_Colreg_Rule19'Result =
          C_bool (CPA_MNM >= Min_CPA_MNM
                  and then
                    (if Visibility_MNM < 2000 then
                       (Unsigned_64 (Safe_Speed_CKN) * 100 <= Unsigned_64 (Rec_Speed_CKN) * 85
                        and then TCPA_Seconds >= Min_TCPA_Seconds)
                     else True)));

   -- 2b. Backward-Compatible 3-Parameter COLREGs Rule 19 Speed Gate (Preserved C Symbol)
   function Verify_Colreg_Rule19_Speed
     (Visibility_MNM : Milli_NM;
      Rec_Speed_CKN  : Centi_Knots;
      Safe_Speed_CKN : Centi_Knots) return C_bool
   with
     Export        => True,
     Convention    => C,
     External_Name => "caelus_spark_verify_colreg19",
     Pre           =>
       (Visibility_MNM <= 100_000
        and then Rec_Speed_CKN <= 10_000
        and then Safe_Speed_CKN <= 10_000),
     Post          =>
       (Verify_Colreg_Rule19_Speed'Result =
          (if Visibility_MNM < 2000 then
             C_bool (Unsigned_64 (Safe_Speed_CKN) * 100 <= Unsigned_64 (Rec_Speed_CKN) * 85)
           else C_bool'(True)));

   -- 3. IMO 7-Digit Weighted Modulo-10 Check-Digit Gate (IMO Resolution A.600(15))
   function Verify_IMO
     (IMO_Candidate : Unsigned_32) return C_bool
   with
     Export        => True,
     Convention    => C,
     External_Name => "caelus_spark_verify_imo",
     Pre           => True,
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

   -- 4. STCW / MLC 2006 Seafarer Rest Hours Gate
   -- (>= 10.0h [100 tenths] in 24h, >= 77.0h [770 tenths] in 7d, 1..2 rest periods, longest >= 6.0h [60 tenths])
   function Verify_STCW_Rest_Hours
     (Rest_24h_Tenths     : Tenths_Hour_24h;
      Rest_7d_Tenths      : Tenths_Hour_7d;
      Longest_Rest_Tenths : Tenths_Hour_24h;
      Rest_Periods_24h    : Rest_Period_Count) return C_bool
   with
     Export        => True,
     Convention    => C,
     External_Name => "caelus_spark_verify_stcw_rest_hours",
     Pre           =>
       (Rest_24h_Tenths <= 240
        and then Rest_7d_Tenths <= 1_680
        and then Longest_Rest_Tenths <= 240
        and then Rest_Periods_24h <= 10),
     Post          =>
       (Verify_STCW_Rest_Hours'Result =
          C_bool (Rest_24h_Tenths >= 100
                  and then Rest_7d_Tenths >= 770
                  and then Rest_Periods_24h >= 1
                  and then Rest_Periods_24h <= 2
                  and then Longest_Rest_Tenths >= 60
                  and then Longest_Rest_Tenths <= Rest_24h_Tenths));

   -- 5. Multi-Regime Sanctions & Dark-Fleet STS Lock Gate (OFAC / EU / UN / UK + AIS Blackout)
   function Verify_Sanction_Lock
     (Ofac_Hit                : Risk_Flag;
      Eu_Hit                  : Risk_Flag;
      Un_Hit                  : Risk_Flag;
      Uk_Hit                  : Risk_Flag;
      Dark_Fleet_Sts_Hit      : Risk_Flag;
      Ais_Gap_Minutes         : Minutes_Duration;
      Max_Allowed_Gap_Minutes : Minutes_Duration) return C_bool
   with
     Export        => True,
     Convention    => C,
     External_Name => "caelus_spark_verify_sanction_lock",
     Pre           =>
       (Ofac_Hit <= 1
        and then Eu_Hit <= 1
        and then Un_Hit <= 1
        and then Uk_Hit <= 1
        and then Dark_Fleet_Sts_Hit <= 1
        and then Ais_Gap_Minutes <= 43_200
        and then Max_Allowed_Gap_Minutes <= 43_200),
     Post          =>
       (Verify_Sanction_Lock'Result =
          C_bool (Ofac_Hit = 0
                  and then Eu_Hit = 0
                  and then Un_Hit = 0
                  and then Uk_Hit = 0
                  and then Dark_Fleet_Sts_Hit = 0
                  and then Ais_Gap_Minutes <= Max_Allowed_Gap_Minutes));

   -- 6. Significant Wave Height (Hs) & Wind Limit Voyage Departure Gate
   function Verify_Weather_Wave_Limit
     (Hs_MM        : Wave_Millimeters;
      Max_Hs_MM    : Wave_Millimeters;
      Wind_CKN     : Wind_Centi_Knots;
      Max_Wind_CKN : Wind_Centi_Knots) return C_bool
   with
     Export        => True,
     Convention    => C,
     External_Name => "caelus_spark_verify_weather_wave_limit",
     Pre           =>
       (Hs_MM <= 50_000
        and then Max_Hs_MM <= 50_000
        and then Wind_CKN <= 25_000
        and then Max_Wind_CKN <= 25_000),
     Post          =>
       (Verify_Weather_Wave_Limit'Result =
          C_bool (Max_Hs_MM > 0
                  and then Max_Wind_CKN > 0
                  and then Hs_MM <= Max_Hs_MM
                  and then Wind_CKN <= Max_Wind_CKN));

end Caelus_Safety_Gate;
