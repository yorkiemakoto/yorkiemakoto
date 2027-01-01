// Positions from Intl.Segmenter, the DOM and streamed packets are UTF-16 offsets.

///|
extern "js" fn tokens(text : String) -> FixedArray[String] =
  #| s => s.match(/[A-Za-z]+(?:['’\-][A-Za-z]+)*|[^\s]\p{M}*|\s+/gu) || []

///|
extern "js" fn readable(text : String) -> Bool =
  #| s => /[\p{L}\p{N}]/u.test(s)

///|
extern "js" fn boundaries(text : String) -> FixedArray[Int32] =
  #| s => typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter('zh',{granularity:'word'}).segment(s), word=>word.index) : []

///|
extern "js" fn punctuation(s : String) -> Bool =
  #| s => /[，、：；。！？,!?:;]\s*$/u.test(s)

///|
extern "js" fn break_after(s : String) -> Bool =
  #| s => /[，、：；。！？,!?:;.]\s*[”’」』）】"]?\s*$/u.test(s)

///|
extern "js" fn stop_range(s : String) -> FixedArray[Int32] =
  #| s => { const m=/[。！？!?；;\n]+[”’」』）】"]*|\.(?=\s|$)/u.exec(s); return m ? [m.index, m[0].length] : [-1,0] }

///|
fn digit_at(s : String, i : Int32) -> Bool {
  i >= 0 && i < s.length() && s[i] >= 48 && s[i] <= 57
}

///|
#export_name("sentenceEnd")
pub fn sentence_end(text : String, complete : Bool, first : Bool) -> Int32 {
  let stop = stop_range(text)
  let n = text.length()
  let i = stop[0]
  if i >= 0 && i < 150 && (complete || text[i] != 46 || i + 1 < n) {
    return i + stop[1]
  }
  let min_length = if first { 16 } else { 32 }
  for k in min_length..<n.min(150) {
    let ch = text[k]
    if !"，,、：:".contains_code_unit(ch) {
      continue
    }
    if !complete && k + 1 == n && (ch == 58 || ch == 44) {
      continue
    }
    if digit_at(text, k - 1) && digit_at(text, k + 1) {
      continue
    }
    if ch == 58 && k + 1 < n && text[k + 1] == 47 {
      continue
    }
    let mut end = k + 1
    while end < n && " \t\n\r".contains_code_unit(text[end]) {
      end += 1
    }
    return end
  }
  if n <= 150 {
    return if complete { n } else { 0 }
  }
  for k = 150; k > 75; k = k - 1 {
    if text[k] == 32 {
      return k + 1
    }
  }
  if text[149] >= 0xd800 && text[149] <= 0xdbff {
    149
  } else {
    150
  }
}

///|
pub(all) struct Word {
  mut text : String
  weight : Double
  mut width : Double
  mut penalty : Double
  mut word_start : Bool
  mut clause_end : Bool
}

///|
pub(all) struct Phrase {
  text : String
  weight : Double
  starts : FixedArray[Int32]
}

///|
#export_name("captionUnits")
pub fn units(text : String) -> FixedArray[Word] {
  let words : Array[Word] = []
  let mut prefix = ""
  for part in tokens(text) {
    if readable(part) {
      let weight = if part[0] < 128 {
        (part.length().to_double() / 3.6).max(1.0)
      } else {
        1.0
      }
      words.push({
        text: prefix + part,
        weight,
        width: 0,
        penalty: 0,
        word_start: false,
        clause_end: false,
      })
      prefix = ""
    } else if prefix != "" ||
      words.is_empty() ||
      "“‘「『（(《【".contains(part) {
      prefix += part
    } else {
      words[words.length() - 1].text += part
    }
  }
  if !words.is_empty() {
    words[words.length() - 1].text += prefix
  }
  let breaks = boundaries(text)
  let indexes : Map[Int32, Bool] = Map([])
  for k in breaks {
    indexes[k] = true
  }
  let mut offset = 0
  for word in words {
    word.word_start = breaks.length() == 0 || indexes.contains(offset)
    word.clause_end = punctuation(word.text)
    offset += word.text.length()
    for c in word.text {
      word.width += if c.to_int() < 128 { 0.53 } else { 1.0 }
    }
    word.penalty = if word.clause_end {
      0
    } else if breaks.length() == 0 || indexes.contains(offset) {
      14
    } else {
      62
    }
  }
  FixedArray::from_array(words)
}

// Choose line breaks for the whole utterance so the last subtitle isn't a single word.

///|
#export_name("captionPhrases")
pub fn phrases(text : String) -> FixedArray[Phrase] {
  let words = units(text)
  let n = words.length()
  let cost = FixedArray::make(n + 1, 1.0e20)
  let next = FixedArray::make(n, 0)
  let weights = FixedArray::make(n, 0.0)
  cost[n] = 0
  for i = n - 1; i >= 0; i = i - 1 {
    let mut width = 0.0
    let mut weight = 0.0
    for j in i..<n {
      width += words[j].width
      weight += words[j].weight
      if width > 20 && j > i {
        break
      }
      let extra = width - 13
      let tail = (6.0 - weight).max(0.0)
      let score = cost[j + 1] +
        14 +
        extra * extra * 0.36 +
        tail * tail * 4 +
        (if j + 1 == n { 0.0 } else { words[j].penalty })
      if score < cost[i] {
        cost[i] = score
        next[i] = j + 1
        weights[i] = weight
      }
    }
  }
  let lines : Array[Phrase] = []
  for i = 0; i < n; i = next[i] {
    let mut line = ""
    for j in i..<next[i] {
      line += words[j].text
    }
    lines.push({
      text: line.trim().to_owned(),
      weight: weights[i],
      starts: FixedArray::make(next[i] - i, 0),
    })
  }
  FixedArray::from_array(lines)
}

// Anchor punctuation to pauses, then distribute syllables over voiced time.

///|
fn time_captions(
  text : String,
  first : Int32,
  last : Int32,
  rms : FixedArray[Double],
  threshold : Double,
  clock : FixedArray[Double],
) -> FixedArray[Phrase] {
  let lines = phrases(text)
  let words : Array[(Word, Phrase, Int32)] = []
  let mut total = 0.0
  for line in lines {
    for index, word in units(line.text) {
      words.push((word, line, index))
      total += word.weight
    }
  }
  let gaps : Array[Int32] = []
  let mut k = first
  while k < last {
    let start = k
    while k < last && rms[k] < threshold {
      k += 1
    }
    if k - start >= 4 {
      gaps.push(k)
    }
    k += 1
  }
  let mut from = first
  let mut weight = 0.0
  let mut previous = 0.0
  let mut start = 0
  for i, item in words {
    weight += item.0.weight
    let complete = i + 1 == words.length()
    if !complete && !break_after(item.0.text) {
      continue
    }
    let mut to = last + 1
    if !complete {
      let rate = (clock[last + 1] - clock[from]) / (total - previous)
      let ideal = clock[from] + rate * (weight - previous)
      let mut distance = (rate * 1.65).min(16.0)
      for gap in gaps {
        let error = (clock[gap] - ideal).abs()
        if gap > from && error < distance {
          to = gap
          distance = error
        }
      }
      if to == last + 1 {
        continue
      }
    }
    let rate = (clock[to] - clock[from]) / (weight - previous)
    let mut elapsed = 0.0
    let mut frame = from
    for j in start..<(i + 1) {
      let (word, line, index) = words[j]
      let target = clock[from] + elapsed * rate
      while frame < to - 1 && (clock[frame] < target || rms[frame] < threshold) {
        frame += 1
      }
      line.starts[index] = frame
      elapsed += word.weight
    }
    from = to
    previous = weight
    start = i + 1
  }
  lines
}
