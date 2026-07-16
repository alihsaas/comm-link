import os
import time
import logging
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from ollama import AsyncClient

# Configure logging
logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO"),
    format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
)
logger = logging.getLogger("llm-worker")

app = FastAPI(title="Independent LLM Worker")

# Pydantic schema for incoming JSON requests
class PromptRequest(BaseModel):
    prompt: str
    system_prompt: str | None = None
    max_tokens: int = 512

@app.post("/generate-text")
async def generate_text(request: PromptRequest):
    start_time = time.perf_counter()
    model_name = os.getenv("LLM_MODEL", "qwen2.5-coder:1.5b")
    ollama_url = os.getenv("OLLAMA_URL", "http://ollama:11434")

    logger.info(
        "Incoming request | model=%s | prompt_len=%d | max_tokens=%d | has_system_prompt=%s",
        model_name, len(request.prompt), request.max_tokens, bool(request.system_prompt)
    )
    logger.debug("Prompt content: %r", request.prompt)

    # Connect to the Ollama container over the internal Docker network
    client = AsyncClient(host=ollama_url)

    try:
        # Build the message array
        messages = []
        if request.system_prompt:
            messages.append({"role": "system", "content": request.system_prompt})
        messages.append({"role": "user", "content": request.prompt})

        logger.debug("Calling Ollama at %s with %d message(s)", ollama_url, len(messages))

        # Generate the response
        response = await client.chat(
            model=model_name,
            messages=messages,
            options={
                "num_ctx": 1024, # Keep context window small to fit in 4GB VRAM
                "num_predict": request.max_tokens
            },
            # CRITICAL FOR 4GB VRAM: 
            # keep_alive=0 forces Ollama to instantly unload the model from the GPU 
            # the second it finishes typing, freeing the GPU for your Whisper container.
            keep_alive=0 
        )

        latency_ms = (time.perf_counter() - start_time) * 1000
        response_text = response['message']['content']

        logger.info(
            "Request completed | model=%s | latency_ms=%.2f | response_len=%d",
            model_name, latency_ms, len(response_text)
        )
        logger.debug("Response content: %r", response_text)

        return {
            "status": "success",
            "model_used": model_name,
            "response": response_text,
            "latency_ms": round(latency_ms, 2)
        }

    except Exception as e:
        latency_ms = (time.perf_counter() - start_time) * 1000
        logger.error(
            "LLM generation failed | model=%s | latency_ms=%.2f | error=%s",
            model_name, latency_ms, str(e), exc_info=True
        )
        raise HTTPException(status_code=500, detail=f"LLM Generation failed: {str(e)}")

@app.get("/health")
async def health():
    logger.debug("Health check requested")
    return {"status": "ok", "service": "llm-worker"}