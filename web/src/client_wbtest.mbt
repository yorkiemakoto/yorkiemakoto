///|
test "stream decoder joins partial records and stops at a terminal row" {
  let turn = conversation()
  turn.busy = true
  let lines : Array[String] = []
  let row = fn(s : StringView) {
    lines.push(s.to_owned())
    if s == "done" {
      turn.busy = false
    }
  }
  turn.feed("你", false, row)
  assert_eq(lines.length(), 0)
  turn.feed("好\r\n\n再见\ndo", false, row)
  assert_eq(lines.join("|"), "你好|再见")
  turn.feed("ne\nlate\n", false, row)
  assert_eq(lines.join("|"), "你好|再见|done")
  assert_eq(turn.pending, "")
  turn.busy = true
  turn.feed("end", true, row)
  assert_eq(lines[3], "end")
}

///|
test "subtitle boundaries preserve the full utterance and UTF-16 pairs" {
  let mut text = ""
  for _ in 0..<149 {
    text += "语"
  }
  text += "🌕。"
  assert_eq(sentence_end(text, false, true), 149)
  assert_eq(sentence_end("18:30", false, true), 0)
  let caption = "你好，MoonBit！"
  assert_eq(units(caption).map(fn(word) { word.text }).join(""), caption)
}

///|
test "syllable pulses follow a rising edge and not a held vowel" {
  let field = new_field()
  let pose = new_pose()
  animate(pose, field, 1.0, 0.02, false, "speaking", false, 0.5)
  assert_eq(pose.waves[0], 0.0)
  animate(pose, field, 1.3, 0.02, false, "speaking", false, 0.5)
  assert_true(pose.waves[0] > 1.0)
  animate(pose, field, 1.4, 0.02, false, "speaking", false, 0.95)
  assert_eq(pose.waves[0], 0.0)
  assert_true(pose.waves[1] > 1.0)
}

///|
test "reduced motion pins the pose but retains the conversation state" {
  let field = new_field()
  let pose = new_pose()
  move_field(field, 0.8, 0.6, 0.0)
  press_field(field, 0.0)
  sample_field(field, 0.8, 0.1, 560, 400, 60, -0.17)
  animate(pose, field, 0.8, 0.1, false, "thinking", true, 0.0)
  assert_true(pose.yaw > -0.13)
  animate(pose, field, 0.0, 0.1, true, "thinking", false, 0.0)
  assert_eq(pose.thinking, 1.0)
  assert_eq(pose.yaw, -0.11)
  assert_eq(pose.blink, 0.0)
  assert_eq(pose.gesture[0], 0.0)
}

///|
test "HTML tokens in a stored quote cannot introduce markup" {
  let result = card(
    "类别", "<img src=x>", "</p><script>", "memory", "abc", "查看",
  )
  assert_false(result.contains("<img"))
  assert_false(result.contains("<script"))
  assert_true(result.contains("&lt;img"))
  assert_false(clean_url("javascript:void(0)"))
}
