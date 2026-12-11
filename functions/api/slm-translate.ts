import { jsonResponse, type PagesContext } from './_shared';
import { checkPaidCall } from './_paid_guard';

function detectLang(text: string): 'en' | 'el' | 'fr' {
  if (/[\u0370-\u03ff]{3,}/.test(text)) return 'el';
  const fr = (
    text.match(
      /\b(madame|monsieur|cordialement|veuillez|conformité|règlement|navire|quai|délai|frais|émissions|surestaries)\b/gi
    ) || []
  ).length;
  const en = (
    text.match(
      /\b(dear|please|regards|vessel|berth|survey|certificate|manifest|deadline|inspection|demurrage|laytime)\b/gi
    ) || []
  ).length;
  return fr >= 2 && fr >= en ? 'fr' : 'en';
}

function extractDeadlines(text: string): string[] {
  const regexes = [
    /\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|juin|juillet|mai|Ιουνίου|Ιουλίου)\s+20\d{2}\b/gi,
    /\b20\d{2}-\d{2}-\d{2}\b/g,
    /\b\d{1,2}\s*(?:business\s*days|days|hours|ώρες|jours|heures)\b/gi,
    /\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g,
  ];
  const out = new Set<string>();
  for (const re of regexes) {
    for (const m of text.match(re) || []) out.add(m.trim());
  }
  return Array.from(out);
}

function extractAmounts(text: string): string[] {
  const hits =
    text.match(/(?:EUR|USD|GBP|€|\$|£)\s*\d[\d\s.,]*|\d[\d\s.,]*\s*(?:EUR|USD|GBP|€|\$|£)/gi) || [];
  return Array.from(new Set(hits.map((h) => h.trim())));
}

export async function onRequestPost(context: PagesContext): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await context.request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'INVALID_JSON_PAYLOAD' }, 400);
  }

  const mode = String(body.mode || 'tool_call');

  if (mode === 'correspondence') {
    const rawText = String(body.rawText || '').trim();
    if (!rawText) {
      return jsonResponse({ error: 'EMPTY_CORRESPONDENCE_TEXT' }, 400);
    }
    const lang = detectLang(rawText);
    const subjectMatch = rawText.match(/^Subject:\s*(.+)$/im);
    const subjectLine = subjectMatch
      ? subjectMatch[1].trim()
      : rawText.split(/\r?\n/).find((l) => l.trim().length > 3)?.trim().slice(0, 96) ||
        'Maritime Correspondence';
    const deadlines = extractDeadlines(rawText);
    const amounts = extractAmounts(rawText);
    const vesselCtx = String(body.activeVesselLabel || '[Active Vessel]');
    const corridorCtx = String(body.activeCorridorLabel || '[Active Corridor]');

    const summaryParts = [
      `Edge maritime translator parsed ${lang.toUpperCase()} correspondence "${subjectLine}".`,
    ];
    if (deadlines.length > 0) summaryParts.push(`Detected deadlines: ${deadlines.join(', ')}.`);
    if (amounts.length > 0) summaryParts.push(`Detected financial amounts: ${amounts.join(', ')}.`);
    if (/(solas|hsc|survey|class|dry-?dock|mes|κλάση|révision)/i.test(rawText)) {
      summaryParts.push('Class survey and safety certificate compliance required.');
    }
    if (/(manifest|schengen|berth|quai|πρυμνοδέτηση|customs|visa)/i.test(rawText)) {
      summaryParts.push('Electronic manifest and berth confirmation required.');
    }
    if (/(laytime|demurrage|surestaries|nor|sof)/i.test(rawText)) {
      summaryParts.push('Laytime / Demurrage time sheet and SOF reconciliation required.');
    }

    const diplomaticReplySubject =
      lang === 'el'
        ? `ΑΠ: ${subjectLine.replace(/^(Re:|ΑΠ:)\s*/i, '')}`
        : lang === 'fr'
          ? `RE : ${subjectLine.replace(/^(Re:|RE\s*:)\s*/i, '')}`
          : `RE: ${subjectLine.replace(/^Re:\s*/i, '')}`;

    const diplomaticReplyBody =
      lang === 'el'
        ? `Αξιότιμοι κύριοι,\n\nΕυχαριστούμε για την ενημέρωση σχετικά με το ${vesselCtx} στη γραμμή ${corridorCtx}. Επιβεβαιώνουμε τη συμμόρφωσή μας εντός των οριζόμενων προθεσμιών${deadlines[0] ? ` (${deadlines[0]})` : ''}.\n\nΜε εκτίμηση,\nCAELUS Maritime Operations`
        : lang === 'fr'
          ? `Madame, Monsieur,\n\nNous accusons réception de votre notification relative au navire ${vesselCtx} (${corridorCtx}). Nos équipes confirment la transmission des justificatifs requis${deadlines[0] ? ` avant ${deadlines[0]}` : ''}.\n\nCordialement,\nCAELUS Maritime Operations`
          : `Dear Sir / Madam,\n\nThank you for your notice regarding ${vesselCtx} on ${corridorCtx}. We confirm compliance with the required documentation and schedule${deadlines[0] ? ` (${deadlines[0]})` : ''}.\n\nKind regards,\nCAELUS Maritime Operations`;

    let turkishExecutiveSummary = summaryParts.join(' ');
    let engine = 'cloudflare_edge';
    let model = 'caelus-edge-maritime-deterministic-v1';

    // Over the limit (or called from another site): keep the deterministic summary, skip the model.
    const aiAllowed = context.env?.AI ? (await checkPaidCall(context, 'translate')).ok : false;
    if (context.env?.AI && aiAllowed) {
      try {
        const aiRaw = await context.env.AI.run('@cf/meta/llama-3.1-8b-instruct-fast', {
          messages: [
            {
              role: 'system',
              content:
                'Summarize the following maritime correspondence in concise, formal Turkish (max 3 sentences), highlighting deadlines, financial amounts, and required compliance actions.',
            },
            { role: 'user', content: rawText.slice(0, 2000) },
          ],
          max_tokens: 220,
          temperature: 0.1,
        });
        const aiObj = aiRaw as { response?: string } | null;
        if (aiObj && typeof aiObj.response === 'string' && aiObj.response.trim().length > 10) {
          turkishExecutiveSummary = aiObj.response.trim();
          engine = 'cloudflare_workers_ai';
          model = '@cf/meta/llama-3.1-8b-instruct-fast';
        }
      } catch {
        // Fall back to deterministic summary if Workers AI quota is exhausted
      }
    }

    return jsonResponse({
      engine,
      model,
      correspondence: {
        detectedLanguage: lang,
        turkishExecutiveSummary,
        extractedDeadlines: deadlines,
        extractedAmounts: amounts,
        diplomaticReplyLang: lang,
        diplomaticReplySubject,
        diplomaticReplyBody,
      },
    });
  }

  // Natural-language command -> structured toolCall
  const query = String(body.query || '').trim();
  const lower = query.toLowerCase();
  let toolName = 'query_notebook';
  const args: Record<string, string | number | boolean> = { searchTerm: query };

  if (/(emniyet|ukc|depth|derinlik|wave|dalga|safety)/i.test(lower)) {
    toolName = 'query_safety_ukc';
  } else if (/(başabaş|breakeven|profit|maliyet|fare|bilet|ebitda)/i.test(lower)) {
    toolName = 'query_breakeven_finance';
  } else if (/(vize|visa|schengen|customs|gümrük|border)/i.test(lower)) {
    toolName = 'query_visa_border';
  } else if (/(hız|speed|fuel|yakıt|schedule|sefer)/i.test(lower)) {
    toolName = 'query_speed_schedule';
  } else if (/(watchlist|alarm|anomali|storm|fırtına)/i.test(lower)) {
    toolName = 'query_watchlist';
  }

  return jsonResponse({
    engine: 'cloudflare_edge',
    model: 'caelus-edge-maritime-deterministic-v1',
    toolCall: { toolName, args },
  });
}
