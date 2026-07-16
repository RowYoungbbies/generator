// 修复AI偶尔返回的、字符串内部含有未转义换行符的JSON(常见于多段落文案)
function repairJsonNewlines(str) {
  let result = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (escaped) {
      result += ch;
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      result += ch;
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      result += ch;
      continue;
    }
    if (inString && (ch === "\n" || ch === "\r" || ch === "\t")) {
      if (ch === "\n") result += "\\n";
      else if (ch === "\r") result += "\\r";
      else result += "\\t";
      continue;
    }
    result += ch;
  }
  return result;
}

export default async function handler(req, res) {
  // 只允许POST请求
  if (req.method !== "POST") {
    return res.status(405).json({ error: "只支持POST请求" });
  }

  const { topic, audience, tone } = req.body;

  if (!topic || !topic.trim()) {
    return res.status(400).json({ error: "主题不能为空" });
  }

  const systemPrompt = `你是一名资深小红书爆款文案写手,擅长写出高互动率的种草笔记。
只输出JSON,不要任何前言、解释或markdown代码块标记,格式严格如下:
{"variants":[{"style":"标签名","title":"标题(带emoji,15-20字,吸引点击)","body":"正文(3-5段,口语化,分段,可用emoji,结尾引导互动)","tags":"#话题1 #话题2 #话题3 #话题4"}]}
生成3个不同风格角度的版本,style字段分别写:'真实体验向'、'干货清单向'、'情绪共鸣向'。`;

  const userPrompt = `产品/主题:${topic}
目标人群:${audience || "泛人群"}
语气风格偏好:${tone || "种草安利"}`;

  try {
    // 关键:密钥从环境变量读取,不写死在代码里
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: "deepseek-v4-flash",
        max_tokens: 2500,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      console.error("DeepSeek API错误:", data);
      return res.status(500).json({ error: "AI服务调用失败" });
    }

    const choice = data.choices && data.choices[0];
    const rawText = choice && choice.message && choice.message.content;
    if (!rawText) {
      return res.status(500).json({ error: "AI没有返回文本内容" });
    }
    if (choice.finish_reason === "length") {
      console.error("回复被截断(达到max_tokens上限)");
    }

    const clean = rawText.replace(/```json|```/g, "").trim();
    const repaired = repairJsonNewlines(clean);
    let parsed;
    try {
      parsed = JSON.parse(repaired);
    } catch (parseErr) {
      console.error("JSON解析仍失败,原始内容:", rawText);
      return res.status(500).json({ error: "AI返回格式异常,请重试一次" });
    }

    return res.status(200).json(parsed);
  } catch (err) {
    console.error("生成失败:", err);
    return res.status(500).json({ error: "生成失败,请重试" });
  }
}
