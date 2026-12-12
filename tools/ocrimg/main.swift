// ocrimg (2026-10-29): Apple Vision text recognition on image files (the same request as tools/aedialog's "ocr"), for tools/clip_picks.py:
// a clip with words on it (subtitles, a quote card) is not a picture for us.
// Usage: ocrimg IMAGE... -> one JSON line per image: {"file": ..., "text": [[string, confidence, area], ...]} (area = the box's share of the image)
import AppKit
import Vision
for path in CommandLine.arguments.dropFirst() {
    var out: [[Any]] = []
    if let img = NSImage(contentsOfFile: path), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) {
        let req = VNRecognizeTextRequest(); req.recognitionLevel = .accurate; req.usesLanguageCorrection = true
        try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
        for o in (req.results ?? []) {
            if let c = o.topCandidates(1).first { out.append([c.string, Double(c.confidence), Double(o.boundingBox.width * o.boundingBox.height)]) }
        }
    }
    let d = try! JSONSerialization.data(withJSONObject: ["file": path, "text": out])
    print(String(data: d, encoding: .utf8)!)
}
