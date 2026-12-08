pragma SPARK_Mode (On);

package body Caelus_Safety_Gate is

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
   is
      Effective_UKC : constant Signed_MM :=
        Signed_MM (Port_Depth_MM)
        - Signed_MM (Vessel_Draft_MM)
        - Signed_MM (Squat_MM)
        - Signed_MM (Wave_Heave_MM);
   begin
      if Vessel_LOA_MM <= Berth_Max_LOA
        and then Vessel_Beam_MM <= Berth_Max_Beam
        and then Effective_UKC >= Signed_MM (Min_UKC_MM)
      then
         return True;
      else
         return False;
      end if;
   end Verify_Berth_UKC;

   function Verify_Colreg_Rule19
     (Visibility_MNM   : Milli_NM;
      Rec_Speed_CKN    : Centi_Knots;
      Safe_Speed_CKN   : Centi_Knots;
      CPA_MNM          : Milli_NM;
      Min_CPA_MNM      : Milli_NM;
      TCPA_Seconds     : Horizon_Seconds;
      Min_TCPA_Seconds : Horizon_Seconds) return C_bool
   is
   begin
      if CPA_MNM < Min_CPA_MNM then
         return False;
      end if;

      if Visibility_MNM < 2000 then
         return C_bool
           (Unsigned_64 (Safe_Speed_CKN) * 100 <= Unsigned_64 (Rec_Speed_CKN) * 85
            and then TCPA_Seconds >= Min_TCPA_Seconds);
      else
         return True;
      end if;
   end Verify_Colreg_Rule19;

   function Verify_Colreg_Rule19_Speed
     (Visibility_MNM : Milli_NM;
      Rec_Speed_CKN  : Centi_Knots;
      Safe_Speed_CKN : Centi_Knots) return C_bool
   is
   begin
      if Visibility_MNM < 2000 then
         return C_bool (Unsigned_64 (Safe_Speed_CKN) * 100 <= Unsigned_64 (Rec_Speed_CKN) * 85);
      else
         return True;
      end if;
   end Verify_Colreg_Rule19_Speed;

   function Verify_IMO
     (IMO_Candidate : Unsigned_32) return C_bool
   is
      D1, D2, D3, D4, D5, D6, D7 : Unsigned_32;
      Weighted_Sum               : Unsigned_32;
   begin
      if IMO_Candidate < 1_000_000 or else IMO_Candidate > 9_999_999 then
         return False;
      end if;

      D1 := (IMO_Candidate / 1_000_000) mod 10;
      D2 := (IMO_Candidate / 100_000) mod 10;
      D3 := (IMO_Candidate / 10_000) mod 10;
      D4 := (IMO_Candidate / 1_000) mod 10;
      D5 := (IMO_Candidate / 100) mod 10;
      D6 := (IMO_Candidate / 10) mod 10;
      D7 := IMO_Candidate mod 10;

      Weighted_Sum := D1 * 7 + D2 * 6 + D3 * 5 + D4 * 4 + D5 * 3 + D6 * 2;
      return C_bool ((Weighted_Sum mod 10) = D7);
   end Verify_IMO;

   function Verify_STCW_Rest_Hours
     (Rest_24h_Tenths     : Tenths_Hour_24h;
      Rest_7d_Tenths      : Tenths_Hour_7d;
      Longest_Rest_Tenths : Tenths_Hour_24h;
      Rest_Periods_24h    : Rest_Period_Count) return C_bool
   is
   begin
      if Rest_24h_Tenths >= 100
        and then Rest_7d_Tenths >= 770
        and then Rest_Periods_24h >= 1
        and then Rest_Periods_24h <= 2
        and then Longest_Rest_Tenths >= 60
        and then Longest_Rest_Tenths <= Rest_24h_Tenths
      then
         return True;
      else
         return False;
      end if;
   end Verify_STCW_Rest_Hours;

   function Verify_Sanction_Lock
     (Ofac_Hit                : Risk_Flag;
      Eu_Hit                  : Risk_Flag;
      Un_Hit                  : Risk_Flag;
      Uk_Hit                  : Risk_Flag;
      Dark_Fleet_Sts_Hit      : Risk_Flag;
      Ais_Gap_Minutes         : Minutes_Duration;
      Max_Allowed_Gap_Minutes : Minutes_Duration) return C_bool
   is
   begin
      if Ofac_Hit = 0
        and then Eu_Hit = 0
        and then Un_Hit = 0
        and then Uk_Hit = 0
        and then Dark_Fleet_Sts_Hit = 0
        and then Ais_Gap_Minutes <= Max_Allowed_Gap_Minutes
      then
         return True;
      else
         return False;
      end if;
   end Verify_Sanction_Lock;

   function Verify_Weather_Wave_Limit
     (Hs_MM        : Wave_Millimeters;
      Max_Hs_MM    : Wave_Millimeters;
      Wind_CKN     : Wind_Centi_Knots;
      Max_Wind_CKN : Wind_Centi_Knots) return C_bool
   is
   begin
      if Max_Hs_MM > 0
        and then Max_Wind_CKN > 0
        and then Hs_MM <= Max_Hs_MM
        and then Wind_CKN <= Max_Wind_CKN
      then
         return True;
      else
         return False;
      end if;
   end Verify_Weather_Wave_Limit;

end Caelus_Safety_Gate;
