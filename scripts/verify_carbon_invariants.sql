PRAGMA integrity_check;
PRAGMA foreign_key_check;

-- Assert zero unsealed or sourceless agency records
SELECT COUNT(*) AS invalid_provenance_count
FROM maritime_agencies
WHERE length(trim(source_url)) = 0 OR length(sha256_provenance) != 64;

-- Assert zero out-of-bounds scorecard metrics
SELECT COUNT(*) AS invalid_scorecard_count
FROM agency_scorecards
WHERE (composite_score IS NOT NULL AND (composite_score < 0.0 OR composite_score > 100.0));
