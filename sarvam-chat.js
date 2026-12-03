import { SarvamAIClient } from "sarvamai";

const apiKey = process.env.SARVAM_API_KEY;

if (!apiKey) {
  console.error("Missing SARVAM_API_KEY. Add it to the .env file.");
  process.exit(1);
}

const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });

const response = await client.chat.completions({
  model: "sarvam-105b-conversations",
  messages: [
    {
      role: "user",
      content: "નમસ્તે! ગુજરાતી ભાષામાં એક વાક્યમાં તમારો પરિચય આપો."
    }
  ]
});

console.log(response.choices[0].message.content);
