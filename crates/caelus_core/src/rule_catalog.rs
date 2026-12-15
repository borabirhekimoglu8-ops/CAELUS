//! Versioned Port-Entry & Arrival Rule Catalog (`crates/caelus_core/rules/port_entry_rules.toml`).
//!
//! Single source of truth for rule IDs, TR/EN plain-language descriptions, legal sources
//! (convention, article, URL), threshold parameters, and embedded SAT/UNSAT test cases.
//! Consumed directly by Rust (`include_str!`) and mirrored byte-for-byte in TypeScript
//! (`src/domain/portEntry/ruleCatalog.ts`, enforced by Vitest parity test).

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::OnceLock;

pub const PORT_ENTRY_RULES_TOML: &str = include_str!("../rules/port_entry_rules.toml");

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum RuleValue {
    Bool(bool),
    Int(i64),
    Float(f64),
    Str(String),
    StrArray(Vec<String>),
}

impl RuleValue {
    #[must_use]
    pub fn as_f64(&self) -> Option<f64> {
        match self {
            Self::Float(v) => Some(*v),
            Self::Int(v) => Some(*v as f64),
            _ => None,
        }
    }

    #[must_use]
    pub fn as_i64(&self) -> Option<i64> {
        match self {
            Self::Int(v) => Some(*v),
            _ => None,
        }
    }

    #[must_use]
    pub fn as_bool(&self) -> Option<bool> {
        match self {
            Self::Bool(v) => Some(*v),
            _ => None,
        }
    }

    #[must_use]
    pub fn as_str(&self) -> Option<&str> {
        match self {
            Self::Str(s) => Some(s.as_str()),
            _ => None,
        }
    }

    #[must_use]
    pub fn as_str_array(&self) -> Option<&[String]> {
        match self {
            Self::StrArray(v) => Some(v.as_slice()),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RuleTestCase {
    pub name: String,
    pub expected: String,
    pub inputs: BTreeMap<String, RuleValue>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RuleDefinition {
    pub id: String,
    pub category: String,
    pub cert_kind: Option<String>,
    pub text_tr: String,
    pub text_en: String,
    pub legal_convention: String,
    pub legal_article: String,
    pub legal_url: String,
    pub parameters: BTreeMap<String, RuleValue>,
    pub tests: Vec<RuleTestCase>,
}

impl RuleDefinition {
    #[must_use]
    pub fn param_f64(&self, key: &str) -> Option<f64> {
        self.parameters.get(key).and_then(RuleValue::as_f64)
    }

    #[must_use]
    pub fn param_bool(&self, key: &str) -> bool {
        self.parameters
            .get(key)
            .and_then(RuleValue::as_bool)
            .unwrap_or(false)
    }

    #[must_use]
    pub fn param_str_array(&self, key: &str) -> Option<&[String]> {
        self.parameters.get(key).and_then(RuleValue::as_str_array)
    }

    #[must_use]
    pub fn legal_source_label(&self) -> String {
        if self.legal_article.is_empty() {
            self.legal_convention.clone()
        } else {
            format!("{} ({})", self.legal_convention, self.legal_article)
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RuleCatalog {
    pub schema_version: String,
    pub updated_utc: String,
    pub rules: Vec<RuleDefinition>,
}

impl RuleCatalog {
    #[must_use]
    pub fn find(&self, id: &str) -> Option<&RuleDefinition> {
        self.rules.iter().find(|r| r.id == id)
    }

    pub fn certificate_rules(&self) -> impl Iterator<Item = &RuleDefinition> {
        self.rules.iter().filter(|r| r.category == "certificate")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Section {
    Root,
    Rule,
    RuleParams,
    RuleTest,
}

fn strip_comment(line: &str) -> &str {
    let mut in_quotes = false;
    let mut escaped = false;
    for (idx, ch) in line.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        match ch {
            '\\' if in_quotes => escaped = true,
            '"' => in_quotes = !in_quotes,
            '#' if !in_quotes => return &line[..idx],
            _ => {}
        }
    }
    line
}

fn parse_quoted_string(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if !trimmed.starts_with('"') || !trimmed.ends_with('"') || trimmed.len() < 2 {
        return Err(format!("expected quoted string, got: {trimmed}"));
    }
    let inner = &trimmed[1..trimmed.len() - 1];
    let mut out = String::with_capacity(inner.len());
    let mut chars = inner.chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('"') => out.push('"'),
                Some('\\') => out.push('\\'),
                Some('n') => out.push('\n'),
                Some('t') => out.push('\t'),
                Some(other) => {
                    out.push('\\');
                    out.push(other);
                }
                None => return Err("unterminated escape in TOML string".to_string()),
            }
        } else {
            out.push(c);
        }
    }
    Ok(out)
}

fn parse_str_array(raw: &str) -> Result<Vec<String>, String> {
    let trimmed = raw.trim();
    if !trimmed.starts_with('[') || !trimmed.ends_with(']') {
        return Err(format!("expected TOML array, got: {trimmed}"));
    }
    let inner = trimmed[1..trimmed.len() - 1].trim();
    if inner.is_empty() {
        return Ok(Vec::new());
    }
    let mut items = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut escaped = false;
    for ch in inner.chars() {
        if escaped {
            cur.push(ch);
            escaped = false;
            continue;
        }
        match ch {
            '\\' if in_quotes => {
                cur.push(ch);
                escaped = true;
            }
            '"' => {
                cur.push(ch);
                in_quotes = !in_quotes;
            }
            ',' if !in_quotes => {
                if !cur.trim().is_empty() {
                    items.push(parse_quoted_string(&cur)?);
                }
                cur.clear();
            }
            _ => cur.push(ch),
        }
    }
    if !cur.trim().is_empty() {
        items.push(parse_quoted_string(&cur)?);
    }
    Ok(items)
}

fn parse_value(raw: &str) -> Result<RuleValue, String> {
    let t = raw.trim();
    if t.starts_with('"') {
        return Ok(RuleValue::Str(parse_quoted_string(t)?));
    }
    if t.starts_with('[') {
        return Ok(RuleValue::StrArray(parse_str_array(t)?));
    }
    if t == "true" {
        return Ok(RuleValue::Bool(true));
    }
    if t == "false" {
        return Ok(RuleValue::Bool(false));
    }
    if !t.contains('.') && !t.contains('e') && !t.contains('E') {
        if let Ok(i) = t.parse::<i64>() {
            return Ok(RuleValue::Int(i));
        }
    }
    if let Ok(f) = t.parse::<f64>() {
        if f.is_finite() {
            return Ok(RuleValue::Float(f));
        }
    }
    Err(format!("unsupported TOML value: {t}"))
}

/// Parses the strict subset of TOML 1.0 used by `crates/caelus_core/rules/port_entry_rules.toml`.
pub fn parse_rule_catalog_toml(src: &str) -> Result<RuleCatalog, String> {
    let mut schema_version = String::new();
    let mut updated_utc = String::new();
    let mut rules: Vec<RuleDefinition> = Vec::new();
    let mut section = Section::Root;

    for (line_no, raw_line) in src.lines().enumerate() {
        let line = strip_comment(raw_line).trim();
        if line.is_empty() {
            continue;
        }
        if line == "[[rules]]" {
            rules.push(RuleDefinition {
                id: String::new(),
                category: String::new(),
                cert_kind: None,
                text_tr: String::new(),
                text_en: String::new(),
                legal_convention: String::new(),
                legal_article: String::new(),
                legal_url: String::new(),
                parameters: BTreeMap::new(),
                tests: Vec::new(),
            });
            section = Section::Rule;
            continue;
        }
        if line == "[rules.parameters]" {
            if rules.is_empty() {
                return Err(format!(
                    "line {}: [rules.parameters] before [[rules]]",
                    line_no + 1
                ));
            }
            section = Section::RuleParams;
            continue;
        }
        if line == "[[rules.tests]]" {
            let Some(rule) = rules.last_mut() else {
                return Err(format!(
                    "line {}: [[rules.tests]] before [[rules]]",
                    line_no + 1
                ));
            };
            rule.tests.push(RuleTestCase {
                name: String::new(),
                expected: String::new(),
                inputs: BTreeMap::new(),
            });
            section = Section::RuleTest;
            continue;
        }

        let Some((k_raw, v_raw)) = line.split_once('=') else {
            return Err(format!(
                "line {}: expected key = value, got: {line}",
                line_no + 1
            ));
        };
        let key = k_raw.trim();
        let val = parse_value(v_raw).map_err(|e| format!("line {}: {e}", line_no + 1))?;

        match section {
            Section::Root => match key {
                "schema_version" => {
                    schema_version = val
                        .as_str()
                        .ok_or_else(|| "schema_version must be string".to_string())?
                        .to_string();
                }
                "updated_utc" => {
                    updated_utc = val
                        .as_str()
                        .ok_or_else(|| "updated_utc must be string".to_string())?
                        .to_string();
                }
                _ => {}
            },
            Section::Rule => {
                let Some(rule) = rules.last_mut() else {
                    return Err("internal parser state: missing rule".to_string());
                };
                let s = val
                    .as_str()
                    .ok_or_else(|| format!("line {}: rule.{key} must be string", line_no + 1))?;
                match key {
                    "id" => rule.id = s.to_string(),
                    "category" => rule.category = s.to_string(),
                    "cert_kind" => rule.cert_kind = Some(s.to_string()),
                    "text_tr" => rule.text_tr = s.to_string(),
                    "text_en" => rule.text_en = s.to_string(),
                    "legal_convention" => rule.legal_convention = s.to_string(),
                    "legal_article" => rule.legal_article = s.to_string(),
                    "legal_url" => rule.legal_url = s.to_string(),
                    other => {
                        return Err(format!(
                            "line {}: unknown rule field '{other}'",
                            line_no + 1
                        ));
                    }
                }
            }
            Section::RuleParams => {
                let Some(rule) = rules.last_mut() else {
                    return Err("internal parser state: missing rule for params".to_string());
                };
                rule.parameters.insert(key.to_string(), val);
            }
            Section::RuleTest => {
                let Some(test) = rules.last_mut().and_then(|r| r.tests.last_mut()) else {
                    return Err("internal parser state: missing test".to_string());
                };
                match key {
                    "name" => {
                        test.name = val
                            .as_str()
                            .ok_or_else(|| "test.name must be string".to_string())?
                            .to_string();
                    }
                    "expected" => {
                        test.expected = val
                            .as_str()
                            .ok_or_else(|| "test.expected must be string".to_string())?
                            .to_string();
                    }
                    _ => {
                        test.inputs.insert(key.to_string(), val);
                    }
                }
            }
        }
    }

    if schema_version.is_empty() {
        return Err("missing schema_version".to_string());
    }
    if rules.is_empty() {
        return Err("rule catalog has no rules".to_string());
    }
    Ok(RuleCatalog {
        schema_version,
        updated_utc,
        rules,
    })
}

/// Returns the parsed static port-entry rule catalog from `crates/caelus_core/rules/port_entry_rules.toml`.
#[must_use]
pub fn port_entry_rule_catalog() -> &'static RuleCatalog {
    static CATALOG: OnceLock<RuleCatalog> = OnceLock::new();
    CATALOG.get_or_init(|| {
        parse_rule_catalog_toml(PORT_ENTRY_RULES_TOML).unwrap_or_else(|_| RuleCatalog {
            schema_version: String::new(),
            updated_utc: String::new(),
            rules: Vec::new(),
        })
    })
}

/// Looks up a rule definition by ID in the versioned catalog.
#[must_use]
pub fn find_rule(id: &str) -> Option<&'static RuleDefinition> {
    port_entry_rule_catalog().find(id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    #[test]
    fn embedded_catalog_has_complete_metadata_and_sat_unsat_cases_for_every_rule() {
        let cat = port_entry_rule_catalog();
        assert_eq!(cat.schema_version, "1.0.0");
        assert!(cat.rules.len() >= 20, "expected >=20 maritime rules");

        let mut seen_ids = BTreeSet::new();
        for rule in &cat.rules {
            assert!(!rule.id.is_empty());
            assert!(
                seen_ids.insert(rule.id.clone()),
                "duplicate rule id: {}",
                rule.id
            );
            assert!(!rule.text_tr.is_empty(), "missing text_tr on {}", rule.id);
            assert!(!rule.text_en.is_empty(), "missing text_en on {}", rule.id);
            assert!(
                !rule.legal_convention.is_empty(),
                "missing legal_convention on {}",
                rule.id
            );
            assert!(
                !rule.legal_article.is_empty(),
                "missing legal_article on {}",
                rule.id
            );
            assert!(
                rule.legal_url.starts_with("https://"),
                "legal_url must be HTTPS on {}: {}",
                rule.id,
                rule.legal_url
            );
            assert!(
                !rule.parameters.is_empty(),
                "missing parameters on {}",
                rule.id
            );
            let has_sat = rule.tests.iter().any(|t| t.expected == "SAT");
            let has_unsat = rule.tests.iter().any(|t| t.expected == "UNSAT");
            assert!(
                has_sat,
                "rule {} must have at least one SAT test case",
                rule.id
            );
            assert!(
                has_unsat,
                "rule {} must have at least one UNSAT test case",
                rule.id
            );
        }
    }
}
