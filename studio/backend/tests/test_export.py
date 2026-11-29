from copy import deepcopy
import json


def test_export_is_portable_and_does_not_compile_files(client, naml_graph, monkeypatch):
    from studio.backend.compiler import compiler
    monkeypatch.setattr(compiler, '_write_generated', lambda *args: (_ for _ in ()).throw(AssertionError('export wrote files')))
    graph = deepcopy(naml_graph)
    graph['train'].update(lr=0.004, epochs=7, accumulate_batch=3, seed=42)
    response = client.post('/api/graph/export', json=graph)
    assert response.status_code == 200
    body = response.json()
    assert body['exp']['policy']['epoch'] == 7
    assert body['exp']['policy']['accumulate_batch'] == 3
    assert body['exp']['policy']['lr'] == 0.004
    assert body['plan']['data'] == body['data']
    assert body['plan']['embed'] == body['embed']
    assert '${' not in json.dumps(body)
    assert len(body['revision']) == 40


def test_export_rejects_invalid_graph(client, naml_graph):
    graph = deepcopy(naml_graph)
    graph['nodes'] = []
    graph['edges'] = []
    assert client.post('/api/graph/export', json=graph).status_code == 422


def test_external_hf_lora_export_and_mode_validation(client, naml_graph):
    graph = deepcopy(naml_graph)
    item = next(n for n in graph['nodes'] if n['component'] == 'item.cnn')
    item['component'] = 'item.externalhf'
    item['params'] = dict(hidden_size=256, model_id='hf-internal-testing/tiny-random-bert',
                          encoding_mode='contextual', use_lora=True, lora_r=8,
                          lora_alpha=16, lora_dropout=0.05, tune_from=-2, lora_target_modules='query,value',
                          freeze_backbone=True, freeze_token_embeddings=True, item_page_size=0)
    response = client.post('/api/graph/export', json=graph)
    assert response.status_code == 200, response.text
    body = response.json()
    config = body['model']['config']['item_config']
    for key in ['use_lora', 'lora_r', 'lora_alpha', 'lora_dropout', 'tune_from', 'lora_target_modules', 'freeze_backbone', 'freeze_token_embeddings']:
        assert config[key] == item['params'][key]
    assert body['model']['config']['item_page_size'] == 0
    item['params']['encoding_mode'] = 'token_embeddings'
    report = client.post('/api/graph/validate', json=graph).json()
    assert not report['valid']
    error = next(e for e in report['errors'] if e['code'] == 'external_lora_mode')
    assert error['translations']['message']['key'] == 'validation.externalLora.message'
    assert client.post('/api/graph/export', json=graph).status_code == 422
