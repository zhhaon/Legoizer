"""Offline LoRA training on tiny BERT and Llama checkpoints."""
from copy import deepcopy

import pytest
import torch
from transformers import BertConfig, BertModel, LlamaConfig, LlamaModel

from model.operators.base_operator import BaseOperator
from model.operators.external_hf_operator import ExternalHFOperator, ExternalHFOperatorConfig


@pytest.fixture(params=['bert', 'llama'])
def checkpoint(request, tmp_path):
    if request.param == 'bert':
        model = BertModel(BertConfig(hidden_size=8, intermediate_size=16, num_hidden_layers=3,
                                    num_attention_heads=2, vocab_size=16, max_position_embeddings=16))
    else:
        model = LlamaModel(LlamaConfig(hidden_size=8, intermediate_size=16, num_hidden_layers=3,
                                      num_attention_heads=2, num_key_value_heads=2, vocab_size=16,
                                      max_position_embeddings=16))
    model.save_pretrained(tmp_path, safe_serialization=True)
    return str(tmp_path)


@pytest.fixture
def make_operator(monkeypatch, checkpoint):
    def initialize(self, config, **kwargs):
        torch.nn.Module.__init__(self)
        self.config = config
    monkeypatch.setattr(BaseOperator, '__init__', initialize)

    def make(**overrides):
        options = dict(model_id='local-test', input_dim=8, hidden_size=4,
                       checkpoint_dir=checkpoint, context_width=8, context_limit=4,
                       lora_r=2, lora_alpha=4, lora_dropout=0.1)
        options.update(overrides)
        return ExternalHFOperator(config=ExternalHFOperatorConfig(**options))
    return make


@pytest.mark.parametrize('freeze', [True, False])
def test_lora_trains_adapters_not_base_and_restores_checkpoints(make_operator, freeze):
    operator = make_operator(use_lora=True, freeze_backbone=freeze)
    operator.train()
    inputs = torch.randn(2, 4, 8, requires_grad=True)
    mask = torch.tensor([[1, 1, 1, 0], [0, 0, 0, 0]])
    result = operator(inputs, mask=mask)
    assert operator.backbone.training  # freeze_backbone must not disable adapter dropout.
    assert result.shape == (2, 4) and torch.isfinite(result).all()
    result.square().sum().backward()
    adapters = [(name, p) for name, p in operator.backbone.named_parameters() if 'lora_' in name]
    assert adapters and all(p.requires_grad for _, p in adapters)
    assert any(p.grad is not None and p.grad.abs().sum() > 0 for _, p in adapters)
    assert all(not p.requires_grad and p.grad is None for name, p in operator.backbone.named_parameters() if 'lora_' not in name)
    assert operator.projection.weight.grad is not None
    assert inputs.grad is not None and torch.isfinite(inputs.grad).all()
    assert operator.get_pretrained_parameter_names() == ['backbone']
    torch.optim.SGD(operator.parameters(), lr=0.01).step()
    operator.eval()
    expected = operator(inputs.detach(), mask=mask)
    restored = make_operator(use_lora=True, freeze_backbone=freeze)
    restored.load_state_dict(deepcopy(operator.state_dict()))
    restored.eval()
    torch.testing.assert_close(restored(inputs.detach(), mask=mask), expected)


@pytest.mark.parametrize('freeze', [True, False])
def test_disabled_lora_keeps_existing_freezing_behavior(make_operator, freeze):
    operator = make_operator(freeze_backbone=freeze)
    assert not operator.config.use_lora
    assert not any('lora_' in n for n, _ in operator.named_parameters())
    operator.train()
    operator(torch.randn(1, 3, 8), mask=torch.ones(1, 3, dtype=torch.long)).sum().backward()
    assert operator.backbone.training is (not freeze)
    trainable = [p for p in operator.backbone.parameters() if p.requires_grad]
    assert bool(trainable) is (not freeze)
    if trainable:
        assert any(p.grad is not None for p in trainable)


def test_explicit_targets_and_invalid_targets(make_operator):
    model = make_operator(use_lora=True)
    suffixes = sorted({name.split('.lora_')[0].split('.')[-1] for name, _ in model.backbone.named_parameters() if 'lora_' in name})
    custom = make_operator(use_lora=True, lora_target_modules=','.join(suffixes))
    assert any('lora_' in name for name, _ in custom.backbone.named_parameters())
    with pytest.raises(ValueError, match='lora_target_modules'):
        make_operator(use_lora=True, lora_target_modules='does_not_exist')


@pytest.mark.parametrize('options', [
    {'encoding_mode': 'token_embeddings'}, {'lora_r': 0}, {'lora_r': True},
    {'tune_from': True}, {'tune_from': 1.5}, {'tune_from': '1'},
    {'lora_alpha': 0}, {'lora_dropout': float('nan')}, {'lora_dropout': 1.1},
])
def test_invalid_lora_config_is_rejected_before_loading(options):
    with pytest.raises(ValueError):
        ExternalHFOperatorConfig(model_id='local-test', input_dim=8, hidden_size=4, use_lora=True, **options)


@pytest.mark.parametrize('start,expected', [(None, {0, 1, 2}), (0, {0, 1, 2}), (1, {2}), (2, set()), (3, set()), (-1, set()), (-2, {2}), (-3, {0, 1, 2})])
def test_starting_layer_limits_adapters_and_preserves_full_forward(make_operator, start, expected):
    import re
    operator = make_operator(use_lora=True, tune_from=start)
    base = operator.backbone.get_base_model() if expected else operator.backbone
    stack = base.encoder.layer if hasattr(base, 'encoder') else base.layers
    visited = []
    hooks = [layer.register_forward_hook(lambda module, inputs, output, i=i: visited.append(i))
             for i, layer in enumerate(stack)]
    adapters = [(name, p) for name, p in operator.backbone.named_parameters() if 'lora_' in name]
    layers = {int(re.search(r'(?:layer|layers)\.(\d+)\.', name)[1]) for name, _ in adapters}
    assert layers == expected
    result = operator(torch.randn(1, 3, 8), mask=torch.ones(1, 3, dtype=torch.long))
    result.square().sum().backward()
    assert visited == [0, 1, 2]
    assert bool(adapters) is bool(expected)
    assert any(p.grad is not None and p.grad.abs().sum() > 0 for _, p in adapters) is bool(expected)
    assert operator.backbone.training is bool(expected)
    assert operator.projection.weight.grad is not None
    assert all(not p.requires_grad for name, p in operator.backbone.named_parameters() if 'lora_' not in name)
    for hook in hooks:
        hook.remove()
    operator.eval()
    inputs, mask = torch.randn(1, 3, 8), torch.ones(1, 3, dtype=torch.long)
    restored = make_operator(use_lora=True, tune_from=start)
    restored.load_state_dict(deepcopy(operator.state_dict()))
    restored.eval()
    torch.testing.assert_close(restored(inputs, mask=mask), operator(inputs, mask=mask))


@pytest.mark.parametrize('start', [4, -4])
def test_out_of_range_start_is_rejected(make_operator, start):
    with pytest.raises(ValueError, match='tune_from must be between -3 and 3'):
        make_operator(use_lora=True, tune_from=start)


def test_full_target_names_cannot_bypass_starting_layer(make_operator):
    operator = make_operator(use_lora=True)
    targets = [name.split('.lora_')[0].removeprefix('base_model.model.')
               for name, _ in operator.backbone.named_parameters() if '.lora_A.' in name]
    selected = make_operator(use_lora=True, tune_from=-2, lora_target_modules=','.join(targets))
    adapters = [name for name, _ in selected.backbone.named_parameters() if 'lora_' in name]
    assert adapters and all('.2.' in name for name in adapters)
    disabled = make_operator(use_lora=False, tune_from=-2)
    assert not any('lora_' in name for name, _ in disabled.named_parameters())


@pytest.mark.parametrize('freeze', [True, False])
@pytest.mark.parametrize('start,expected', [(None, {0, 1, 2}), (0, {0, 1, 2}), (-3, {0, 1, 2}), (1, {2}), (-2, {2}), (-1, set())])
def test_tune_from_also_limits_unfrozen_backbone_without_lora(make_operator, freeze, start, expected):
    import re
    operator = make_operator(use_lora=False, freeze_backbone=freeze, tune_from=start)
    operator.train()
    result = operator(torch.randn(1, 3, 8), mask=torch.ones(1, 3, dtype=torch.long))
    result.square().sum().backward()
    layers = {int(match[1]) for name, p in operator.backbone.named_parameters()
              if p.requires_grad and (match := re.search(r'(?:layer|layers)\.(\d+)\.', name))}
    assert layers == (set() if freeze else expected)
    assert operator.backbone.training is (not freeze and bool(expected))
    assert operator.projection.weight.grad is not None
    assert all(p.grad is None for p in operator.backbone.parameters() if not p.requires_grad)
