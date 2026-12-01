//! Full-Text Offline Maritime Index (`tantivy` with LZ4 docstore compression, zero `zstd-sys`).
//!
//! Provides sub-millisecond (`< 1 ms` warm) lookup over UN/LOCODE hubs, MARPOL / FuelEU rules,
//! 12 IACS classes, 12 IG P&I + TurkPi clubs, and ship compliance records.

use std::path::Path;
use tantivy::collector::TopDocs;
use tantivy::index::{Index, IndexBuilder, IndexSettings};
use tantivy::query::QueryParser;
use tantivy::schema::{Field, Schema, TantivyDocument, Value, STORED, STRING, TEXT};
use tantivy::store::Compressor;
use tantivy::{doc, IndexReader, IndexWriter, ReloadPolicy};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MaritimeDoc {
    pub doc_id: String,
    pub category: String,
    pub title: String,
    pub body: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SearchHit {
    pub doc_id: String,
    pub category: String,
    pub title: String,
    pub score: f32,
}

pub struct MaritimeSearchIndex {
    index: Index,
    reader: IndexReader,
    f_doc_id: Field,
    f_category: Field,
    f_title: Field,
    f_body: Field,
}

impl MaritimeSearchIndex {
    fn build_schema() -> (Schema, Field, Field, Field, Field) {
        let mut builder = Schema::builder();
        let f_doc_id = builder.add_text_field("doc_id", STRING | STORED);
        let f_category = builder.add_text_field("category", STRING | STORED);
        let f_title = builder.add_text_field("title", TEXT | STORED);
        let f_body = builder.add_text_field("body", TEXT | STORED);
        (builder.build(), f_doc_id, f_category, f_title, f_body)
    }

    fn lz4_settings() -> IndexSettings {
        IndexSettings {
            docstore_compression: Compressor::Lz4,
            ..Default::default()
        }
    }

    /// Creates an in-memory LZ4-compressed maritime index seeded with core regulations and ports.
    pub fn open_in_ram_seeded() -> tantivy::Result<Self> {
        let (schema, f_doc_id, f_category, f_title, f_body) = Self::build_schema();
        let index = IndexBuilder::new()
            .schema(schema)
            .settings(Self::lz4_settings())
            .create_in_ram()?;
        let reader = index
            .reader_builder()
            .reload_policy(ReloadPolicy::Manual)
            .try_into()?;
        let idx = Self {
            index,
            reader,
            f_doc_id,
            f_category,
            f_title,
            f_body,
        };
        idx.add_documents(&default_maritime_corpus())?;
        Ok(idx)
    }

    /// Opens an existing Tantivy index on disk or creates and seeds a new one under `dir`.
    pub fn open_or_create_dir(dir: &Path) -> tantivy::Result<Self> {
        let (schema, f_doc_id, f_category, f_title, f_body) = Self::build_schema();
        let existed = dir.join("meta.json").exists();
        if !existed {
            std::fs::create_dir_all(dir)?;
        }
        let index = if existed {
            Index::open_in_dir(dir)?
        } else {
            IndexBuilder::new()
                .schema(schema)
                .settings(Self::lz4_settings())
                .create_in_dir(dir)?
        };
        let reader = index
            .reader_builder()
            .reload_policy(ReloadPolicy::Manual)
            .try_into()?;
        let idx = Self {
            index,
            reader,
            f_doc_id,
            f_category,
            f_title,
            f_body,
        };
        if !existed {
            idx.add_documents(&default_maritime_corpus())?;
        }
        Ok(idx)
    }

    /// Appends documents to the index and commits synchronously.
    pub fn add_documents(&self, docs: &[MaritimeDoc]) -> tantivy::Result<()> {
        let mut writer: IndexWriter = self.index.writer(15_000_000)?;
        for d in docs {
            writer.add_document(doc!(
                self.f_doc_id => d.doc_id.as_str(),
                self.f_category => d.category.as_str(),
                self.f_title => d.title.as_str(),
                self.f_body => d.body.as_str(),
            ))?;
        }
        writer.commit()?;
        self.reader.reload()?;
        Ok(())
    }

    /// Executes a fast indexed query across code, category, title, and regulation body.
    pub fn search(&self, query_text: &str, limit: usize) -> tantivy::Result<Vec<SearchHit>> {
        let searcher = self.reader.searcher();
        let query_parser = QueryParser::for_index(
            &self.index,
            vec![self.f_doc_id, self.f_category, self.f_title, self.f_body],
        );
        let query = query_parser.parse_query(query_text)?;
        let top_docs = searcher.search(&query, &TopDocs::with_limit(limit).order_by_score())?;

        let mut hits = Vec::with_capacity(top_docs.len());
        for (score, addr) in top_docs {
            let retrieved = searcher.doc::<TantivyDocument>(addr)?;
            let doc_id = retrieved
                .get_first(self.f_doc_id)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let category = retrieved
                .get_first(self.f_category)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let title = retrieved
                .get_first(self.f_title)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            hits.push(SearchHit {
                doc_id,
                category,
                title,
                score,
            });
        }
        Ok(hits)
    }
}

/// Core maritime knowledge documents for instant offline query resolution.
#[must_use]
pub fn default_maritime_corpus() -> Vec<MaritimeDoc> {
    vec![
        MaritimeDoc {
            doc_id: "UN-TRIZM".to_string(),
            category: "PORT".to_string(),
            title: "Izmir Alsancak Limani TRIZM".to_string(),
            body: "Izmir Korfezi TRIZM Ege feeder ve Ro-Pax terminali derinlik 10.5 metre".to_string(),
        },
        MaritimeDoc {
            doc_id: "UN-GRPIR".to_string(),
            category: "PORT".to_string(),
            title: "Piraeus Port Authority GRPIR".to_string(),
            body: "Piraeus GRPIR Aegean transshipment berth depth 16.5m Med MoU".to_string(),
        },
        MaritimeDoc {
            doc_id: "UN-TRIST".to_string(),
            category: "STRAIT".to_string(),
            title: "Istanbul Bogazi TRIST Montreux".to_string(),
            body: "Turkish Straits Montreux 1936 passage pilotage 38m air draft limit".to_string(),
        },
        MaritimeDoc {
            doc_id: "REG-FUELEU".to_string(),
            category: "REGULATION".to_string(),
            title: "FuelEU Maritime WtW Intensity 89.34".to_string(),
            body: "FuelEU Maritime Well-to-Wake greenhouse intensity threshold 89.34 gCO2eq/MJ EU ETS 2025".to_string(),
        },
        MaritimeDoc {
            doc_id: "INS-FEB20".to_string(),
            category: "INSURANCE".to_string(),
            title: "20 Subat IG P&I Blue Card Yenileme".to_string(),
            body: "12 International Group P&I Clubs TurkPi Bunker 2001 CLC92 Nairobi WRC Athens Blue Cards Feb 20".to_string(),
        },
        MaritimeDoc {
            doc_id: "CLASS-IACS".to_string(),
            category: "CLASS".to_string(),
            title: "12 IACS Klas Kuruluslari".to_string(),
            body: "ABS BV CCS CRS DNV IRS KR LR ClassNK PRS RINA RS Paris MoU PSC low risk".to_string(),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn resolves_maritime_queries_and_completes_warm_lookup_under_1ms() {
        let dir = std::env::temp_dir().join(format!("caelus_tantivy_test_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let idx = MaritimeSearchIndex::open_or_create_dir(&dir).unwrap();

        let port_hits = idx.search("TRIZM", 5).unwrap();
        assert!(!port_hits.is_empty());
        assert_eq!(port_hits[0].doc_id, "UN-TRIZM");

        let reg_hits = idx.search("FuelEU", 5).unwrap();
        assert_eq!(reg_hits[0].doc_id, "REG-FUELEU");

        // Warm latency check across 50 queries: average must be strictly under 1 ms
        let _ = idx.search("Montreux", 3).unwrap();
        let t0 = Instant::now();
        for _ in 0..50 {
            let hits = idx.search("Blue Card", 3).unwrap();
            assert!(!hits.is_empty());
        }
        let elapsed_us = t0.elapsed().as_micros();
        let avg_us = elapsed_us / 50;
        assert!(
            avg_us < 1_000,
            "Expected < 1000 us per warm tantivy lookup, measured {avg_us} us"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
