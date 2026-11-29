from app.orchestrator.session import speech_chunks
def test_speech_chunks_removes_code_and_keeps_sentences():
    assert speech_chunks("Hi. ```x=1``` Bye!") == ["Hi.", "code omitted Bye!"]
